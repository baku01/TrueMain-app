package lol.truemain.mobile.session

import android.app.Application
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lol.truemain.mobile.link.Discovery
import lol.truemain.mobile.link.LinkClient
import lol.truemain.mobile.link.LinkResponse
import lol.truemain.mobile.link.LinkState
import lol.truemain.mobile.link.LinkUnavailable
import lol.truemain.mobile.link.PcInfo
import lol.truemain.mobile.store.PairingStore
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SessionTest {
    private val open = LinkState.Open(PcInfo("PC"), "local")
    private val check = Json.parseToJsonElement("""{"state":"InProgress","timer":10}""")
    private val app = LinkResponse(200, Json.parseToJsonElement("""{"connected":true}"""))
    private val offline = Json.parseToJsonElement("""{"connected":false}""")
    private val absent = LinkResponse(404, JsonNull)

    private fun TestScope.client(): LinkClient {
        val context = RuntimeEnvironment.getApplication()
        val http = OkHttpClient()
        return LinkClient(PairingStore(context), Discovery(context, http), http, backgroundScope)
    }

    @Test
    fun continuousSamplesKeepTheClockButReconnectionStartsFresh() = runTest {
        val link = client()
        var alerts = 0
        val session = Session(link, backgroundScope, onReady = { alerts++ }, now = { testScheduler.currentTime })
        val otherReads = CompletableDeferred<Unit>()
        val posts = mutableListOf<String>()
        var offer = check
        link.fake = { method, path, _ ->
            when {
                method == "POST" -> { posts.add(path); LinkResponse(204, JsonNull) }
                path == Session.READY_CHECK -> LinkResponse(200, offer)
                else -> { otherReads.await(); if (path == Session.APP_STATE) app else absent }
            }
        }
        link.showState(open)
        runCurrent()
        assertEquals(2000L, session.readyDeadline.value)
        link.onEvent(Session.READY_CHECK, Json.parseToJsonElement("""{"state":"InProgress","timer":9}"""))
        assertEquals(2000L, session.readyDeadline.value)
        advanceTimeBy(1000)
        session.refresh(Session.READY_CHECK)
        assertEquals(2000L, session.readyDeadline.value)
        assertEquals(1, alerts)
        link.showState(LinkState.Offline(null))
        advanceTimeBy(3000)
        offer = Json.parseToJsonElement("""{"state":"InProgress","timer":1,"playerResponse":"None"}""")
        link.showState(open)
        runCurrent()
        assertEquals(15000L, session.readyDeadline.value)
        advanceTimeBy(300)
        link.onEvent(Session.READY_CHECK, offer)
        assertEquals(15000L, session.readyDeadline.value)
        assertEquals(2, alerts)
        assertTrue(posts.isEmpty())
        assertTrue(session.act("POST", "${Session.READY_CHECK}/accept"))
        assertEquals(listOf("${Session.READY_CHECK}/accept"), posts)
        otherReads.complete(Unit)
        runCurrent()
        assertEquals(2, alerts)
        assertEquals(1, posts.size)
    }

    @Test
    fun anOfferThatStartedAfterTheOldDeadlineDoesNotInheritIt() = runTest {
        val link = client()
        var alerts = 0
        val session = Session(link, backgroundScope, onReady = { alerts++ }, now = { testScheduler.currentTime })
        link.fake = { method, path, _ ->
            assertEquals("GET", method)
            if (path == Session.APP_STATE) app else absent
        }
        link.showState(open)
        runCurrent()
        link.onEvent(Session.READY_CHECK, Json.parseToJsonElement("""{"state":"InProgress","timer":0}"""))
        assertEquals(12000L, session.readyDeadline.value)
        link.showState(LinkState.Offline(null))
        advanceTimeBy(15000)
        link.showState(open)
        link.onEvent(Session.READY_CHECK, Json.parseToJsonElement("""{"state":"InProgress","timer":1}"""))
        runCurrent()
        assertEquals(26000L, session.readyDeadline.value)
        assertEquals(2, alerts)
    }

    @Test
    fun identicalTimerAfterLongDisconnectStartsAtTheNewSample() = runTest {
        reconnectOffer(returnAt = 21_000L, timer = 1, expectedEnd = 32_000L)
    }

    @Test
    fun replacementAfterQuickRefusalCanOutliveTheFirstDeadline() = runTest {
        reconnectOffer(returnAt = 6_000L, timer = 2, expectedEnd = 16_000L)
    }

    private suspend fun TestScope.reconnectOffer(returnAt: Long, timer: Int, expectedEnd: Long) {
        val link = client()
        var alerts = 0
        var posts = 0
        val session = Session(link, backgroundScope, onReady = { alerts++ }, now = { testScheduler.currentTime })
        fun sample(seconds: Int) = Json.parseToJsonElement(
            """{"state":"InProgress","timer":$seconds,"playerResponse":"None"}""",
        )
        var offer = sample(1)
        link.fake = { method, path, _ ->
            when {
                method == "POST" -> { posts++; LinkResponse(204, JsonNull) }
                path == Session.READY_CHECK -> LinkResponse(200, offer)
                path == Session.APP_STATE -> app
                else -> absent
            }
        }
        link.showState(open)
        runCurrent()
        assertEquals(11_000L, session.readyDeadline.value)
        link.showState(LinkState.Offline(null))
        advanceTimeBy(returnAt)
        offer = sample(timer)
        link.showState(open)
        runCurrent()
        assertEquals(expectedEnd, session.readyDeadline.value)
        advanceTimeBy(6_000)
        assertEquals(expectedEnd, session.readyDeadline.value)
        assertEquals(2, alerts)
        assertEquals(0, posts)
        assertTrue(session.act("POST", "${Session.READY_CHECK}/accept"))
        assertEquals(1, posts)
    }

    @Test
    fun dismissalCannotHideANewOfferWithTheSameTimer() = runTest {
        val link = client()
        var alerts = 0
        var posts = 0
        val session = Session(link, backgroundScope, onReady = { alerts++ }, now = { testScheduler.currentTime })
        link.fake = { method, path, _ ->
            when {
                method == "POST" -> { posts++; LinkResponse(204, JsonNull) }
                path == Session.APP_STATE -> app
                path == Session.READY_CHECK -> LinkResponse(200, check)
                else -> absent
            }
        }
        link.showState(open)
        runCurrent()
        advanceTimeBy(2000)
        runCurrent()
        session.dismissExpiredReady(2000L)
        runCurrent()
        assertNull(session.readyDeadline.value)
        assertEquals(1, alerts)
        link.showState(LinkState.Offline(null))
        advanceTimeBy(18_000)
        link.showState(open)
        runCurrent()
        assertEquals(22_000L, session.readyDeadline.value)
        assertEquals(2, alerts)
        assertEquals(0, posts)
        assertTrue(session.act("POST", "${Session.READY_CHECK}/accept"))
        assertEquals(1, posts)
    }

    @Test
    fun anEventAfterDismissalReopensOnTheSameSocketButAnOlderGetCannot() = runTest {
        val link = client()
        val session = Session(link, backgroundScope, now = { testScheduler.currentTime })
        val old = CompletableDeferred<LinkResponse>()
        val posts = mutableListOf<String>()
        var reads = 0
        link.fake = { method, path, _ ->
            when {
                method == "POST" -> { posts.add(path); LinkResponse(204, JsonNull) }
                path == Session.APP_STATE -> app
                path == Session.READY_CHECK -> if (++reads == 1) LinkResponse(200, check) else old.await()
                else -> absent
            }
        }
        link.showState(open)
        advanceTimeBy(2000)
        runCurrent()
        assertEquals(2, reads)
        session.dismissExpiredReady(2000L)
        assertNull(session.readyDeadline.value)
        old.complete(LinkResponse(200, Json.parseToJsonElement("""{"state":"InProgress","timer":0}""")))
        runCurrent()
        assertNull(session.readyDeadline.value)
        assertEquals(check, session.state(Session.READY_CHECK).value)
        assertEquals(2, reads)
        advanceTimeBy(500)
        link.onEvent(Session.READY_CHECK, check)
        assertEquals(4500L, session.readyDeadline.value)
        assertTrue(posts.isEmpty())
        assertTrue(session.act("POST", "${Session.READY_CHECK}/accept"))
        assertEquals(listOf("${Session.READY_CHECK}/accept"), posts)
    }

    @Test
    fun lcuLossPhaseExitDeclineAndEndEachRetireTheOldOffer() = runTest {
        val link = client()
        var alerts = 0
        val session = Session(link, backgroundScope, onReady = { alerts++ }, now = { testScheduler.currentTime })
        link.fake = { method, path, _ ->
            assertEquals("GET", method)
            when (path) {
                Session.APP_STATE -> app
                Session.READY_CHECK -> LinkResponse(200, check)
                else -> absent
            }
        }
        link.showState(open)
        runCurrent()
        advanceTimeBy(500)
        link.onEvent(Session.APP_STATE, offline)
        assertNull(session.readyDeadline.value)
        link.onEvent(Session.APP_STATE, app.body)
        runCurrent()
        assertEquals(2500L, session.readyDeadline.value)
        advanceTimeBy(500)
        link.onEvent(Session.GAMEFLOW_PHASE, JsonPrimitive("ReadyCheck"))
        link.onEvent(Session.GAMEFLOW_PHASE, JsonPrimitive("Matchmaking"))
        assertNull(session.readyDeadline.value)
        link.onEvent(Session.READY_CHECK, check)
        assertEquals(3000L, session.readyDeadline.value)
        advanceTimeBy(500)
        link.onEvent(Session.READY_CHECK, Json.parseToJsonElement("""{"state":"InProgress","playerResponse":"Declined"}"""))
        assertNull(session.readyDeadline.value)
        assertFalse(session.act("POST", "${Session.READY_CHECK}/accept"))
        link.onEvent(Session.READY_CHECK, check)
        assertEquals(3500L, session.readyDeadline.value)
        advanceTimeBy(500)
        link.onEvent(Session.READY_CHECK, Json.parseToJsonElement("""{"state":"EveryoneReady"}"""))
        assertNull(session.readyDeadline.value)
        assertFalse(session.act("POST", "${Session.READY_CHECK}/accept"))
        link.onEvent(Session.READY_CHECK, check)
        assertEquals(4000L, session.readyDeadline.value)
        assertEquals(5, alerts)
        val generation = session.readyGeneration.value
        link.onEvent(Session.READY_CHECK, Json.parseToJsonElement("""{"state":"InProgress","playerResponse":"Accepted"}"""))
        assertFalse(session.act("POST", "${Session.READY_CHECK}/accept"))
        link.onEvent(Session.READY_CHECK, check)
        assertEquals(4000L, session.readyDeadline.value)
        assertEquals(generation + 1L, session.readyGeneration.value)
        assertEquals(6, alerts)
    }

    @Test
    fun rotationWithAnIncreasingTimerDoesNotRestartTheOfferOrBuzzAgain() = runTest {
        val link = client()
        var alerts = 0
        val session = Session(link, backgroundScope, onReady = { alerts++ }, now = { testScheduler.currentTime })
        var offer = Json.parseToJsonElement("""{"state":"InProgress","timer":1,"playerResponse":"None"}""")
        link.fake = { method, path, _ ->
            assertEquals("GET", method)
            when (path) {
                Session.APP_STATE -> app
                Session.READY_CHECK -> LinkResponse(200, offer)
                else -> absent
            }
        }
        link.showState(open)
        runCurrent()
        val generation = session.readyGeneration.value
        advanceTimeBy(3500)
        offer = Json.parseToJsonElement("""{"state":"InProgress","timer":4,"playerResponse":"None"}""")
        link.wake()
        runCurrent()
        assertEquals(offer, session.state(Session.READY_CHECK).value)
        assertEquals(11_000L, session.readyDeadline.value)
        assertEquals(generation, session.readyGeneration.value)
        assertEquals(1, alerts)
    }

    @Test
    fun wakeOnAnOpenSocketSharesOneReadyReadWithExpiry() = runTest {
        val link = client()
        var alerts = 0
        val session = Session(link, backgroundScope, onReady = { alerts++ }, now = { testScheduler.currentTime })
        link.fake = { _, path, _ -> if (path == Session.APP_STATE) app else absent }
        link.showState(open)
        runCurrent()
        link.onEvent(Session.READY_CHECK, check)
        val requests = mutableListOf<String>()
        val reply = CompletableDeferred<LinkResponse>()
        link.fake = { method, path, _ ->
            assertEquals("GET", method)
            requests.add(path)
            reply.await()
        }
        advanceTimeBy(2000)
        runCurrent()
        link.wake()
        link.wake()
        runCurrent()
        reply.complete(LinkResponse(200, check))
        runCurrent()
        assertEquals(listOf(Session.READY_CHECK), requests)
        assertEquals(2000L, session.readyDeadline.value)
        advanceTimeBy(500)
        link.wake()
        runCurrent()
        assertEquals(listOf(Session.READY_CHECK, Session.READY_CHECK), requests)
        assertEquals(2000L, session.readyDeadline.value)
        assertEquals(1, alerts)
    }

    @Test
    fun staleAppSnapshotCannotEraseANewerOfferButAnExplicitDisconnectCan() = runTest {
        val link = client()
        val session = Session(link, backgroundScope, now = { testScheduler.currentTime })
        val snapshot = CompletableDeferred<LinkResponse>()
        var posts = 0
        link.fake = { method, path, _ ->
            when {
                method == "POST" -> { posts++; LinkResponse(204, JsonNull) }
                path == Session.APP_STATE -> snapshot.await()
                else -> absent
            }
        }
        link.showState(open)
        runCurrent()
        link.onEvent(Session.READY_CHECK, check)
        val accept = "${Session.READY_CHECK}/accept"
        assertEquals(0, posts)
        assertTrue(session.act("POST", accept))
        snapshot.complete(LinkResponse(200, offline))
        runCurrent()
        assertEquals(check, session.state(Session.READY_CHECK).value)
        assertEquals(2000L, session.readyDeadline.value)
        assertTrue(session.act("POST", accept))
        link.onEvent(Session.APP_STATE, offline)
        assertNull(session.readyDeadline.value)
        assertFalse(session.act("POST", accept))
        assertEquals(2, posts)
    }

    @Test
    fun transientFailuresKeepTheLobbyAndRecoverWithoutAnotherEvent() = runTest {
        val link = client()
        val session = Session(link, backgroundScope)
        var appReads = 0
        var lobbyReads = 0
        link.fake = { method, path, _ ->
            assertEquals("GET", method)
            when (path) {
                Session.APP_STATE -> if (++appReads == 1) throw LinkUnavailable("timeout") else app
                Session.LOBBY -> when (++lobbyReads) {
                    1 -> LinkResponse(200, JsonPrimitive("first"))
                    2 -> LinkResponse(502, JsonNull)
                    else -> LinkResponse(200, JsonPrimitive("second"))
                }
                else -> absent
            }
        }
        link.showState(open)
        advanceTimeBy(600)
        assertEquals(app.body, session.state(Session.APP_STATE).value)
        link.onEvent(Session.APP_STATE, Json.parseToJsonElement("""{"connected":true,"riotId":"A#B"}"""))
        runCurrent()
        assertEquals(JsonPrimitive("first"), session.state(Session.LOBBY).value)
        advanceTimeBy(600)
        assertEquals(JsonPrimitive("second"), session.state(Session.LOBBY).value)
        assertEquals(3, lobbyReads)
        assertFalse(session.retryAvailable.value)
    }

    @Test
    fun retryFromAnOldConnectionCannotReadOnItsReplacement() = runTest {
        val link = client()
        val session = Session(link, backgroundScope)
        var attempts = 0
        link.fake = { method, path, _ ->
            assertEquals("GET", method)
            when (path) {
                Session.APP_STATE -> app
                Session.LOBBY -> if (++attempts == 1) LinkResponse(502, JsonNull) else LinkResponse(200, JsonPrimitive("new"))
                else -> absent
            }
        }
        link.showState(open)
        runCurrent()
        link.showState(LinkState.Offline(null))
        link.showState(open)
        advanceTimeBy(5000)
        assertEquals(2, attempts)
        assertEquals(JsonPrimitive("new"), session.state(Session.LOBBY).value)
        assertFalse(session.retryAvailable.value)
    }

    @Test
    fun retriesAreBoundedAndAnEventRetiresTheManualRetry() = runTest {
        val link = client()
        val session = Session(link, backgroundScope)
        var lobbyReads = 0
        link.fake = { method, path, _ ->
            assertEquals("GET", method)
            when (path) {
                Session.APP_STATE -> app
                Session.LOBBY -> { lobbyReads++; LinkResponse(429, JsonNull) }
                else -> absent
            }
        }
        link.showState(open)
        advanceTimeBy(10000)
        assertEquals(3, lobbyReads)
        assertTrue(session.retryAvailable.value)
        session.retryFailed()
        runCurrent()
        link.onEvent(Session.LOBBY, JsonPrimitive("current"))
        advanceTimeBy(10000)
        assertEquals(4, lobbyReads)
        assertEquals(JsonPrimitive("current"), session.state(Session.LOBBY).value)
        assertFalse(session.retryAvailable.value)
    }

    @Test
    fun eventsWinOverPendingInitialReadsIncludingErrorsAndDeletes() = runTest {
        val link = client()
        val session = Session(link, backgroundScope, now = { testScheduler.currentTime })
        val release = CompletableDeferred<Unit>()
        val waiting = mutableSetOf<String>()
        link.fake = { _, path, _ ->
            if (path == Session.APP_STATE) app else {
                waiting += path
                release.await()
                if (path == Session.READY_CHECK) LinkResponse(404, JsonNull) else LinkResponse(200, JsonPrimitive("old"))
            }
        }
        link.showState(open)
        runCurrent()
        assertEquals(Session.FOLLOWED.toSet() - Session.APP_STATE, waiting)
        val draft = Json.parseToJsonElement("""{"localPlayerCellId":1}""")
        link.onEvent(Session.READY_CHECK, check)
        link.onEvent(Session.CHAMP_SELECT, draft)
        link.onEvent(Session.LOBBY, JsonNull)
        release.complete(Unit)
        runCurrent()
        assertEquals(check, session.state(Session.READY_CHECK).value)
        assertEquals(draft, session.state(Session.CHAMP_SELECT).value)
        assertNull(session.state(Session.LOBBY).value)
    }

    @Test
    fun reconnectToTheSamePcClearsActionsAndRejectsOldReplies() = runTest {
        val link = client()
        val session = Session(link, backgroundScope)
        val pending = CompletableDeferred<LinkResponse>()
        link.fake = { _, path, _ -> if (path == Session.APP_STATE) app else pending.await() }
        link.showState(open)
        runCurrent()
        link.onEvent(Session.CHAMP_SELECT, Json.parseToJsonElement("{}"))
        link.showState(LinkState.Offline(null))
        val next = CompletableDeferred<LinkResponse>()
        link.fake = { _, path, _ -> if (path == Session.APP_STATE) app else next.await() }
        link.showState(open)
        runCurrent()
        pending.complete(LinkResponse(200, check))
        runCurrent()
        assertNull(session.draft.value)
        assertNull(session.state(Session.READY_CHECK).value)
        assertFalse(session.act("POST", "${Session.CHAMP_SELECT}/actions/1/complete"))
        assertFalse(session.act("POST", "${Session.READY_CHECK}/accept"))
        next.complete(LinkResponse(404, JsonNull))
        runCurrent()
    }

    @Test
    fun restoringTheSameTurnDoesNotRestartItsClockOrAlert() = runTest {
        val link = client()
        var alerts = 0
        val session = Session(link, backgroundScope, onTurn = { alerts++ }, now = { testScheduler.currentTime })
        val turn = Json.parseToJsonElement(
            """{"gameId":1,"localPlayerCellId":1,
                "actions":[[{"id":2,"actorCellId":1,"isAllyAction":true,"isInProgress":true,"type":"ban"}]],
                "timer":{"phase":"BAN_PICK","adjustedTimeLeftInPhase":8000}}""",
        )
        link.fake = { _, path, _ ->
            when (path) {
                Session.APP_STATE -> app
                Session.CHAMP_SELECT -> LinkResponse(200, turn)
                else -> LinkResponse(404, JsonNull)
            }
        }
        link.showState(open)
        runCurrent()
        advanceTimeBy(1000)
        link.onEvent(Session.APP_STATE, Json.parseToJsonElement("""{"connected":true,"riotId":"A#B"}"""))
        runCurrent()
        link.showState(LinkState.Offline(null))
        advanceTimeBy(1000)
        link.showState(open)
        runCurrent()
        assertEquals(1, alerts)
        assertEquals(8000L, session.draft.value?.deadlineMs)
        link.onEvent(Session.APP_STATE, offline)
        assertNull(session.draft.value)
        assertFalse(session.act("POST", "${Session.CHAMP_SELECT}/actions/2/complete"))
        advanceTimeBy(2000)
        link.onEvent(Session.APP_STATE, Json.parseToJsonElement("""{"connected":true,"riotId":"A#B"}"""))
        runCurrent()
        assertEquals(1, alerts)
        assertEquals(8000L, session.draft.value?.deadlineMs)
        link.onEvent(Session.APP_STATE, Json.parseToJsonElement("""{"connected":true,"riotId":"C#D"}"""))
        runCurrent()
        assertEquals(2, alerts)
        assertEquals(12000L, session.draft.value?.deadlineMs)
    }

    @Test
    fun expiryRechecksOnceAndOnlyTheClientCanRejectALateTap() = runTest {
        val link = client()
        var reads = 0
        var alerts = 0
        var posts = 0
        val session = Session(link, backgroundScope, onReady = { alerts++ }, now = { testScheduler.currentTime })
        link.fake = { method, path, _ ->
            when {
                method == "POST" -> { posts++; LinkResponse(409, JsonNull) }
                path == Session.APP_STATE -> app
                path == Session.READY_CHECK -> { reads++; LinkResponse(200, check) }
                else -> absent
            }
        }
        link.showState(open)
        runCurrent()
        assertEquals(2000L, session.readyDeadline.value)
        advanceTimeBy(2000)
        runCurrent()
        assertEquals(2, reads)
        advanceTimeBy(15_000)
        assertEquals(2000L, session.readyDeadline.value)
        assertEquals(2, reads)
        assertEquals(1, alerts)
        assertEquals(0, posts)
        assertFalse(session.act("POST", "${Session.READY_CHECK}/accept"))
        assertEquals(1, posts)
    }
}
