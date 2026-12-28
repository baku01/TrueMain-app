package lol.truemain.mobile.link

import androidx.annotation.VisibleForTesting
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.channels.Channel as Queue
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonElement
import lol.truemain.mobile.store.PairedDesktop
import lol.truemain.mobile.store.PairingStore
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString

/** Where the link to the desktop stands. */
sealed interface LinkState {
    /** No desktop paired yet. */
    data object NotPaired : LinkState

    data class Connecting(val address: String?) : LinkState

    /** Asking every address of the network where the desktop went. */
    data object Searching : LinkState

    data class Open(val pc: PcInfo, val address: String) : LinkState

    /** Not reachable now; retried on its own. `code` says why when the desktop said. */
    data class Offline(val code: String?) : LinkState

    /** The desktop no longer knows this phone (forgotten, its key changed): pair again. */
    data class Revoked(val code: String) : LinkState
}

data class LinkResponse(val status: Int, val body: JsonElement) {
    val ok: Boolean get() = status in 200..299
}

/** The request could not be carried: no link, or no answer in time. */
class LinkUnavailable(message: String) : Exception(message)

/**
 * The phone's connection to its desktop: pairs from a QR code, then keeps a
 * link open for as long as the app runs — reconnecting with a growing pause,
 * looking for the desktop on the network when its address stops answering.
 *
 * Every touch of the `PhoneLink` goes through one queue, in order: the
 * channel's counter nonces make any reordering fatal.
 */
class LinkClient(
    private val store: PairingStore,
    private val discovery: Discovery,
    private val http: OkHttpClient,
    private val scope: CoroutineScope,
) {
    private val _state = MutableStateFlow<LinkState>(if (store.desktop() == null) LinkState.NotPaired else LinkState.Connecting(null))
    val state: StateFlow<LinkState> = _state.asStateFlow()

    /** True once a desktop has completed pairing (or was faked in screenshot tests). */
    private val _paired = MutableStateFlow(store.desktop() != null)
    val paired: StateFlow<Boolean> = _paired.asStateFlow()

    // Deliver documents in frame order. Reset them before exposing a new open connection to the UI.
    internal var onReset: (Boolean) -> Unit = {}
    internal var onOpen: () -> Unit = {}
    internal var onWake: () -> Unit = {}
    internal var onEvent: (String, JsonElement) -> Unit = { _, _ -> }

    private fun publish(state: LinkState, newPair: Boolean = false) {
        val unpaired = state is LinkState.NotPaired || state is LinkState.Revoked
        if (state is LinkState.Open || unpaired || _state.value is LinkState.Open) onReset(unpaired || newPair)
        _state.value = state
        if (state is LinkState.Open) onOpen()
    }

    private suspend fun transition(state: LinkState) {
        val owner = currentCoroutineContext()
        synchronized(this) {
            owner.ensureActive()
            publish(state)
        }
    }

    private val queue = Queue<suspend () -> Unit>(Queue.UNLIMITED)
    private val socketClient = http.newBuilder()
        .connectTimeout(3, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS)
        .build()

    private var session: Session? = null
    private var loop: Job? = null
    private var pairing = false

    private fun stop() {
        loop?.cancel()
        loop = null
        pairing = false
        session?.close()
        session = null
    }

    init {
        scope.launch { for (work in queue) work() }
    }

    /** Keep the paired desktop's link open from now on. */
    @Synchronized
    fun start() {
        if (loop?.isActive == true || store.desktop() == null) return
        loop = scope.launch { keepConnected() }
    }

    /**
     * Back in front of the player: a link that still reads as open may have
     * died while the phone slept (Wi-Fi asleep, the app frozen, the desktop
     * dropping a phone it stopped hearing). Ask it at once and, with no word
     * back within [WAKE_MILLIS], reconnect instead of showing a stale client.
     */
    @Synchronized
    fun wake() {
        val current = session
        if (_state.value is LinkState.Open) {
            if (current?.isOpen == true) current.probe()
            onWake()
        } else retry()
    }

    /** Connect again at once (the player tapped retry, or came back to the app). */
    @Synchronized
    fun retry() {
        // Never cancel an active pairing attempt when MainActivity.onResume() fires
        // right after the QR scanner activity closes or a truemain:// deep link opens.
        if (pairing || _state.value is LinkState.Open || _state.value is LinkState.Revoked || store.desktop() == null) return
        stop()
        start()
    }

    /** Pair with the desktop whose QR code was scanned; the result shows in `state`. */
    @Synchronized
    fun pair(invite: Invite) {
        stop()
        pairing = true
        publish(LinkState.Connecting(invite.addresses.firstOrNull()))
        loop = scope.launch {
            try {
                val addresses = invite.addresses.ifEmpty {
                    transition(LinkState.Searching)
                    discovery.scan().map { it.address }
                }
                var reason = "unreachable"
                for (address in addresses) {
                    transition(LinkState.Connecting(address))
                    when (val outcome = attempt(address, Target.Pair(invite))) {
                        is Outcome.Opened -> {
                            if (awaitClose(outcome)) keepConnected()
                            return@launch
                        }
                        is Outcome.Refused -> {
                            reason = if (!outcome.authenticated && store.desktop() != null) UNCONFIRMED else outcome.code
                            if (outcome.authenticated) break
                        }
                        Outcome.Unreachable -> Unit
                    }
                }
                transition(LinkState.Offline(reason))
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (_: Exception) {
                transition(LinkState.Offline("unreachable"))
            } finally {
                synchronized(this@LinkClient) { if (isActive) pairing = false }
            }
        }
    }

    /** Unpair: this phone forgets the desktop (the desktop keeps its record until it forgets the phone too). */
    @Synchronized
    fun forget() {
        stop()
        store.forgetDesktop()
        _paired.value = false
        publish(LinkState.NotPaired)
    }

    /** Answers every request in place of the desktop when set (screenshot tests); null in the app. */
    @VisibleForTesting
    internal var fake: (suspend (method: String, path: String, body: JsonElement?) -> LinkResponse)? = null

    /** Shows [state] as if the link had reached it (screenshot tests). */
    @VisibleForTesting
    @Synchronized
    internal fun showState(state: LinkState) {
        _paired.value = state !is LinkState.NotPaired && state !is LinkState.Revoked
        publish(state)
    }

    suspend fun request(
        method: String,
        path: String,
        body: JsonElement? = null,
        timeoutMillis: Long = 10_000,
        connection: LinkState.Open? = state.value as? LinkState.Open,
    ): LinkResponse {
        val current = synchronized(this) {
            if (connection == null || _state.value !== connection) throw LinkUnavailable("not connected")
            session?.takeIf { it.isOpen }
        }
        fake?.let { return it(method, path, body) }
        if (current == null) throw LinkUnavailable("not connected")
        return current.request(method, path, body, timeoutMillis)
    }

    private sealed interface Outcome {
        data class Opened(val session: Session) : Outcome
        data class Refused(val code: String, val authenticated: Boolean) : Outcome
        data object Unreachable : Outcome
    }

    private suspend fun keepConnected() {
        var pause = 1_000L
        while (currentCoroutineContext().isActive) {
            val desktop = store.desktop() ?: run { transition(LinkState.NotPaired); return }
            val target = Target.Resume(B64.decode(desktop.pcKey, KEY_LEN))
            var refusal: Outcome.Refused? = null

            suspend fun tryAddresses(addresses: List<String>): Outcome.Opened? {
                for (address in addresses) {
                    transition(LinkState.Connecting(address))
                    when (val result = attempt(address, target)) {
                        is Outcome.Opened -> return result
                        is Outcome.Refused -> {
                            refusal = result
                            if (result.authenticated) return null
                        }
                        Outcome.Unreachable -> Unit
                    }
                }
                return null
            }

            var opened = tryAddresses(desktop.addresses)
            if (opened == null && refusal?.authenticated != true) {
                transition(LinkState.Searching)
                val candidates = discovery.scan().map { it.address }
                opened = tryAddresses(candidates)
            }
            val rejected = refusal
            if (opened != null) {
                pause = 1_000L
                if (!awaitClose(opened)) return
            } else if (rejected != null && rejected.authenticated && rejected.code in REVOKED) {
                transition(LinkState.Revoked(rejected.code))
                return
            } else {
                // An address can now belong to a different desktop, even one we used before.
                transition(LinkState.Offline(if (rejected?.authenticated == false) UNCONFIRMED else rejected?.code))
            }
            delay(pause)
            pause = (pause * 2).coerceAtMost(15_000L)
        }
    }

    /** Only a sealed refusal ends reconnection. A socket close reason alone is not proof. */
    private suspend fun awaitClose(opened: Outcome.Opened): Boolean {
        val current = opened.session
        val code = try {
            current.closed.await()
        } finally {
            synchronized(this) { if (session === current) session = null }
            current.close()
        }
        val revoked = current.authenticatedError?.takeIf { it in REVOKED }
        if (revoked != null) transition(LinkState.Revoked(revoked))
        else transition(LinkState.Offline(if (code in REVOKED) UNCONFIRMED else code))
        return revoked == null
    }

    private suspend fun attempt(address: String, target: Target): Outcome {
        val owner = currentCoroutineContext()
        val attemptSession = synchronized(this) {
            owner.ensureActive()
            Session(address, target).also { session = it }
        }
        var active = false
        return try {
            val pc = withTimeout(HANDSHAKE_TIMEOUT) { attemptSession.opened.await() }
            synchronized(this) {
                owner.ensureActive()
                if (target is Target.Pair) {
                    store.saveDesktop(
                        PairedDesktop(
                            B64.encode(target.invite.pcKey),
                            pc.name.ifEmpty { target.invite.name },
                            (listOf(address) + pc.addresses).distinct(),
                        ),
                    )
                    pairing = false
                    _paired.value = true
                } else {
                    store.rememberAddress(address)
                }
                publish(LinkState.Open(pc, address), newPair = target is Target.Pair)
                active = true
            }
            Outcome.Opened(attemptSession)
        } catch (error: LinkException) {
            if (error.code in TRANSPORT) Outcome.Unreachable
            else Outcome.Refused(error.code, attemptSession.authenticatedError == error.code)
        } catch (_: TimeoutCancellationException) {
            Outcome.Unreachable
        } finally {
            if (!active) {
                synchronized(this) { if (session === attemptSession) session = null }
                attemptSession.close()
            }
            attemptSession.activated.complete(Unit)
        }
    }

    private inner class Session(val address: String, target: Target) : WebSocketListener() {
        private val link: PhoneLink
        private val hello: Frame
        private val socket: WebSocket
        private val pending = HashMap<Long, CompletableDeferred<LinkResponse>>()
        private var pinger: Job? = null
        val opened = CompletableDeferred<PcInfo>()
        val activated = CompletableDeferred<Unit>()
        val authenticatedError get() = link.authenticatedError

        private fun current() = synchronized(this@LinkClient) { session === this && !closed.isCompleted }
        /** When the desktop was last heard from, any frame at all: the link's only proof of life. */
        @Volatile private var lastHeard = System.nanoTime()
        val closed = CompletableDeferred<String>()
        @Volatile var isOpen = false
            private set

        init {
            val started = PhoneLink.start(store.identity(), target)
            link = started.first
            hello = started.second
            socket = socketClient.newWebSocket(Request.Builder().url("ws://$address$PATH").build(), this)
        }

        override fun onOpen(webSocket: WebSocket, response: Response) {
            queue.trySend { if (current()) send(hello) }
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            lastHeard = System.nanoTime()
            queue.trySend { receive(Frame.Text(text)) }
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
            lastHeard = System.nanoTime()
            queue.trySend { receive(Frame.Binary(bytes.toByteArray())) }
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            webSocket.close(1000, null)
            queue.trySend { finish(reason.ifEmpty { "closed" }) }
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
            queue.trySend { finish(reason.ifEmpty { "closed" }) }
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            queue.trySend { finish("unreachable") }
        }

        private fun send(frame: Frame) {
            when (frame) {
                is Frame.Text -> socket.send(frame.text)
                is Frame.Binary -> socket.send(frame.bytes.toByteString())
            }
        }

        private suspend fun receive(frame: Frame) {
            if (!current()) return
            val steps = try {
                link.receive(frame)
            } catch (error: LinkException) {
                finish(error.code)
                return
            }
            for (step in steps) {
                when (step) {
                    is PhoneStep.Send -> if (current()) send(step.frame)
                    is PhoneStep.Opened -> {
                        isOpen = true
                        opened.complete(step.pc)
                        activated.await()
                        if (!current()) return
                        lastHeard = System.nanoTime()
                        pinger = scope.launch {
                            while (isActive && isOpen) {
                                delay(PING_EVERY)
                                // The desktop answers every ping: this long without a frame, the socket is dead
                                // even if the system has not said so (it can take minutes to).
                                if (silentFor() > SILENCE_MILLIS) {
                                    queue.trySend { finish(SILENT) }
                                    break
                                }
                                queue.trySend { if (isOpen && current()) runCatching { send(link.ping()) } }
                            }
                        }
                    }
                    is PhoneStep.Response -> synchronized(this@LinkClient) {
                        if (current()) pending.remove(step.id)?.complete(LinkResponse(step.status, step.body))
                    }
                    is PhoneStep.Event -> synchronized(this@LinkClient) {
                        if (current()) onEvent(step.uri, step.payload)
                    }
                }
            }
        }

        suspend fun request(method: String, path: String, body: JsonElement?, timeoutMillis: Long): LinkResponse {
            val answer = CompletableDeferred<LinkResponse>()
            var id = -1L
            queue.send {
                if (!isOpen || !current()) {
                    answer.completeExceptionally(LinkUnavailable("not connected"))
                } else {
                    val (requestId, frame) = link.request(method, path, body)
                    id = requestId
                    pending[requestId] = answer
                    send(frame)
                }
            }
            return try {
                withTimeout(timeoutMillis) { answer.await() }
            } catch (_: TimeoutCancellationException) {
                queue.trySend { pending.remove(id) }
                throw LinkUnavailable("no answer from the desktop")
            }
        }

        private fun silentFor(): Long = (System.nanoTime() - lastHeard) / 1_000_000

        /** A ping now, and the link dropped (so reconnected) if the desktop does not answer it soon. */
        fun probe() {
            val asked = System.nanoTime()
            queue.trySend { if (isOpen && current()) runCatching { send(link.ping()) } }
            scope.launch {
                delay(WAKE_MILLIS)
                if (isOpen && lastHeard - asked < 0) queue.trySend { finish(SILENT) }
            }
        }

        private fun finish(code: String) {
            if (closed.isCompleted) return
            isOpen = false
            pinger?.cancel()
            opened.completeExceptionally(LinkException(code))
            for (answer in pending.values) answer.completeExceptionally(LinkUnavailable(code))
            pending.clear()
            socket.cancel()
            closed.complete(code)
        }

        fun close() {
            socket.cancel()
            queue.trySend { finish("closed") }
        }
    }

    companion object {
        internal const val UNCONFIRMED = "desktop-unconfirmed"
        private const val HANDSHAKE_TIMEOUT = 8_000L
        private const val PING_EVERY = 10_000L

        /** No frame from the desktop for this long, pongs included: the link is dead. */
        private const val SILENCE_MILLIS = 25_000L

        /** How long a ping sent on waking may take to be answered. */
        private const val WAKE_MILLIS = 3_000L

        /** Why a link that went quiet was dropped; a reconnect follows, as for any loss. */
        private const val SILENT = "silent"

        /** The desktop dropped this phone for good: retrying cannot help. */
        private val REVOKED = setOf("unknown-phone", "forgotten")

        /** Not a refusal by the desktop: the address did not answer as one. */
        private val TRANSPORT = setOf("unreachable", "closed")
    }
}
