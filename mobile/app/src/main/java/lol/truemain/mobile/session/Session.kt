package lol.truemain.mobile.session

import android.os.SystemClock
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import lol.truemain.mobile.lcu.bool
import lol.truemain.mobile.lcu.double
import lol.truemain.mobile.lcu.isNull
import lol.truemain.mobile.lcu.str
import lol.truemain.mobile.lcu.string
import lol.truemain.mobile.link.LinkClient
import lol.truemain.mobile.link.LinkResponse
import lol.truemain.mobile.link.LinkState
import lol.truemain.mobile.link.LinkUnavailable
import lol.truemain.mobile.ui.draft.Draft
import lol.truemain.mobile.ui.draft.DraftTimeline

/**
 * The client as the phone sees it: one `StateFlow` per endpoint the desktop
 * forwards (`phone_link::allow::EVENTS`), filled by a read when the link
 * opens and kept current by the events after. A screen collects the
 * endpoints it shows; nothing polls.
 */
class Session(
    private val link: LinkClient,
    private val scope: CoroutineScope,
    private val onTurn: () -> Unit = {},
    private val onReady: () -> Unit = {},
    private val now: () -> Long = SystemClock::elapsedRealtime,
) {
    private val flows = FOLLOWED.associateWith { MutableStateFlow<JsonElement?>(null) }
    private class Read(val connection: LinkState.Open, val started: Long)
    private val reads = mutableMapOf<String, Read>()
    private var revision = 0L
    private val changed = mutableMapOf<String, Long>()
    private val failed = mutableSetOf<String>()
    private val _retryAvailable = MutableStateFlow(false)
    val retryAvailable = _retryAvailable.asStateFlow()
    private val timeline = DraftTimeline()
    private val _draft = MutableStateFlow<Draft?>(null)
    val draft = _draft.asStateFlow()
    private val _phase = MutableStateFlow("None")
    val phase = _phase.asStateFlow()
    private val _readyDeadline = MutableStateFlow<Long?>(null)
    val readyDeadline = _readyDeadline.asStateFlow()
    private val _readyGeneration = MutableStateFlow(0L)
    internal val readyGeneration = _readyGeneration.asStateFlow()
    private var readyEnd: Long? = null
    private var expiry: Job? = null
    private var dismissed = false
    private var identity: Pair<Boolean, String?>? = null
    private var account: String? = null

    // The link holds its monitor while switching sockets and dispatching events. A read may
    // commit under the same monitor only if neither an event nor a newer read has superseded it.
    init {
        link.onReset = { unpaired ->
            reads.clear()
            changed.clear()
            failed.clear()
            _retryAvailable.value = false
            flows.values.forEach { it.value = null }
            _phase.value = "None"
            _draft.value = null
            clearReady()
            identity = null
            if (unpaired) {
                account = null
                timeline.clear()
            }
        }
        link.onOpen = ::refreshAll
        link.onWake = {
            if (READY_CHECK !in reads) schedule(READY_CHECK)
        }
        link.onEvent = { uri, payload -> applyDocument(uri, payload.takeUnless { it.isNull }) }
    }

    private fun retire(uri: String) {
        reads.remove(uri)
        failed.remove(uri)
        _retryAvailable.value = failed.isNotEmpty()
    }

    // A draft turn has an ID across interruptions. A ready check does not.
    private fun hide(uri: String) {
        retire(uri)
        flows[uri]?.value = null
        when (uri) {
            GAMEFLOW_PHASE -> _phase.value = "None"
            CHAMP_SELECT -> _draft.value = null
            READY_CHECK -> clearReady()
        }
    }

    private fun applyDocument(uri: String, body: JsonElement?, read: Read? = null) {
        val flow = flows[uri] ?: return
        retire(uri)
        changed[uri] = ++revision
        fun newer(other: String) = read != null && (changed[other] ?: 0L) > read.started
        val receivedAt = now()
        when (uri) {
            GAMEFLOW_PHASE -> {
                val next = body.string ?: "None"
                if (_phase.value == "ReadyCheck" && next != "ReadyCheck" && !newer(READY_CHECK)) applyDocument(READY_CHECK, null)
                _phase.value = next
            }
            CHAMP_SELECT -> {
                if (body == null) timeline.clear()
                _draft.value = body?.let { timeline.sample(it, receivedAt, onTurn) }
            }
            READY_CHECK -> sampleReady(body, receivedAt)
            APP_STATE -> {
                val next = (body.bool("connected") == true) to body.str("riotId")?.takeIf { it.isNotBlank() }
                val previous = identity
                identity = next
                val switched = next.first && account != null && next.second != null && account != next.second
                if (next.first && next.second != null) account = next.second
                if (switched || !next.first || previous != null && next != previous) {
                    for (document in FOLLOWED) {
                        if (document == APP_STATE || document == THEME || newer(document)) continue
                        if (switched && document == CHAMP_SELECT) timeline.clear()
                        if (!next.first || switched) hide(document)
                        if (next.first) schedule(document)
                    }
                }
            }
        }
        flow.value = body
    }

    private fun sampleReady(body: JsonElement?, receivedAt: Long) {
        if (body.str("state") != "InProgress") return clearReady()
        val response = body.str("playerResponse") ?: "None"
        if (response != "None" && response != "Accepted") return clearReady()
        // Never infer continuity across a gap from elapsed seconds. Two offers can
        // have identical timers, even when the first one's deadline is still ahead.
        val previous = flows[READY_CHECK]?.value
        val timer = body.double("timer")?.takeIf { it.isFinite() && it >= 0 }
        val restarted = timer != null && timer < (previous.double("timer") ?: 0.0) &&
            (timer == 0.0 || receivedAt >= (readyEnd ?: receivedAt))
        if (restarted || response == "None" && previous.str("playerResponse") == "Accepted") {
            clearReady()
        }
        val first = readyEnd == null
        // A dismissal covers only the displayed sample. A fresh confirmation can
        // reopen the check without buzzing again for the same offer on rotation.
        if (dismissed && response == "None") {
            readyEnd = null
            dismissed = false
        }
        val elapsed = timer?.let { (it * 1000).toLong() }
        val end = receivedAt + (READY_DURATION - (elapsed ?: 0L)).coerceIn(0L, READY_DURATION)
        val deadline = minOf(readyEnd ?: end, end)
        if (deadline != readyEnd) {
            readyEnd = deadline
            expiry?.cancel()
            expiry = scope.launch {
                delay((deadline - now()).coerceAtLeast(0L))
                synchronized(link) {
                    if (_readyDeadline.value == deadline && READY_CHECK !in reads) schedule(READY_CHECK)
                }
            }
        }
        _readyDeadline.value = deadline.takeUnless { dismissed }
        if (first && response == "None") onReady()
    }

    private fun clearReady() {
        if (readyEnd != null) _readyGeneration.value++
        expiry?.cancel()
        expiry = null
        readyEnd = null
        dismissed = false
        _readyDeadline.value = null
    }

    fun dismissExpiredReady(deadline: Long) = synchronized(link) {
        if (_readyDeadline.value == deadline && now() >= deadline) {
            // A pending expiry or wake read predates the tap and cannot reopen the dialog.
            retire(READY_CHECK)
            dismissed = true
            _readyDeadline.value = null
        }
    }

    /** The endpoint's current body; null while there is none (no lobby, no champion select). */
    fun state(uri: String): StateFlow<JsonElement?> =
        flows[uri]?.asStateFlow() ?: error("$uri is not an endpoint the desktop forwards")

    fun refreshAll() = synchronized(link) {
        for (uri in FOLLOWED) schedule(uri)
    }

    fun retryFailed() = synchronized(link) {
        for (uri in failed.toList()) schedule(uri)
    }

    private fun schedule(uri: String) {
        val token = begin(uri) ?: return
        scope.launch { finishRead(uri, token) }
    }

    private fun begin(uri: String): Read? {
        if (uri !in flows) return null
        val connection = link.state.value as? LinkState.Open ?: return null
        retire(uri)
        return Read(connection, revision).also { reads[uri] = it }
    }

    suspend fun refresh(uri: String) {
        val token = synchronized(link) { begin(uri) } ?: return
        finishRead(uri, token)
    }

    private suspend fun finishRead(uri: String, token: Read) {
        fun current() = reads[uri] === token && link.state.value === token.connection
        for (attempt in 0..GET_RETRIES) {
            if (attempt > 0) delay(500L * attempt)
            synchronized(link) { if (!current()) return }
            val response = try {
                link.request("GET", uri, connection = token.connection)
            } catch (_: LinkUnavailable) {
                null
            }
            synchronized(link) {
                if (!current()) return
                if (response != null && (response.ok || response.status == 404)) {
                    applyDocument(uri, response.body.takeIf { response.ok && !it.isNull }, token)
                    return
                }
                val transient = response == null || response.status == 429 || response.status in 500..599
                if (!transient || attempt == GET_RETRIES) {
                    reads.remove(uri)
                    failed.add(uri)
                    _retryAvailable.value = true
                    return
                }
            }
        }
    }

    suspend fun get(path: String): LinkResponse = link.request("GET", path)
    suspend fun post(path: String, body: JsonElement? = null): LinkResponse = write("POST", path, body)
    suspend fun put(path: String, body: JsonElement? = null): LinkResponse = write("PUT", path, body)
    suspend fun patch(path: String, body: JsonElement? = null): LinkResponse = write("PATCH", path, body)
    suspend fun delete(path: String): LinkResponse = write("DELETE", path, null)

    /** A stale button can outlive a disconnect by one frame. Bind its write to this open socket. */
    private suspend fun write(method: String, path: String, body: JsonElement?): LinkResponse {
        val connection = synchronized(link) {
            val open = link.state.value as? LinkState.Open ?: throw LinkUnavailable("not connected")
            val current = when {
                // The local estimate is for display only. The client decides whether a tap is late.
                path.startsWith("$READY_CHECK/") -> flows[READY_CHECK]?.value.str("state") == "InProgress" &&
                    (flows[READY_CHECK]?.value.str("playerResponse") ?: "None") == "None"
                path.startsWith("/lol-champ-select/") -> _draft.value != null
                path.startsWith("$LOBBY/") || path == LOBBY && method != "POST" -> flows[LOBBY]?.value != null
                path.startsWith("$INVITATIONS/") -> flows[INVITATIONS]?.value != null
                path == CURRENT_RUNE_PAGE -> flows[RUNE_PAGES]?.value != null
                else -> flows[APP_STATE]?.value.bool("connected") == true
            }
            if (!current) throw LinkUnavailable("waiting for client state")
            open
        }
        return link.request(method, path, body, connection = connection)
    }

    /** A write, answered with whether the client took it; a lost link reads as refused. */
    suspend fun act(method: String, path: String, body: JsonElement? = null): Boolean = try {
        write(method, path, body).ok
    } catch (_: LinkUnavailable) {
        false
    }

    companion object {
        private const val GET_RETRIES = 2
        internal const val READY_DURATION = 12_000L
        const val APP_STATE = "/truemain/state"
        const val GAME = "/truemain/game"
        /** The desktop's theme (`ui/theme/ThemeStore.kt`). */
        const val THEME = "/truemain/theme"
        const val GAMEFLOW_PHASE = "/lol-gameflow/v1/gameflow-phase"
        const val GAMEFLOW_SESSION = "/lol-gameflow/v1/session"
        const val LOBBY = "/lol-lobby/v2/lobby"
        const val INVITATIONS = "/lol-lobby/v2/received-invitations"
        const val SEARCH = "/lol-matchmaking/v1/search"
        const val READY_CHECK = "/lol-matchmaking/v1/ready-check"
        const val CHAMP_SELECT = "/lol-champ-select/v1/session"
        const val CURRENT_CHAMPION = "/lol-champ-select/v1/current-champion"
        const val PICKABLE = "/lol-champ-select/v1/pickable-champion-ids"
        const val RUNE_PAGES = "/lol-perks/v1/pages"
        const val CURRENT_RUNE_PAGE = "/lol-perks/v1/currentpage"

        /** Mirrors `phone_link::allow::EVENTS` on the desktop. */
        val FOLLOWED = listOf(
            APP_STATE, GAME, THEME, GAMEFLOW_PHASE, GAMEFLOW_SESSION, LOBBY, INVITATIONS, SEARCH, READY_CHECK,
            CHAMP_SELECT, CURRENT_CHAMPION, PICKABLE, RUNE_PAGES, CURRENT_RUNE_PAGE,
        )

        val EMPTY: JsonElement = JsonNull
    }
}
