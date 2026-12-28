package lol.truemain.mobile.ui.draft

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test

class DraftTimelineTest {
    private fun sample(id: Int, left: Long, game: Long = 42) = Json.parseToJsonElement(
        """{"gameId":$game,"localPlayerCellId":1,
            "actions":[[{"id":$id,"actorCellId":1,"type":"pick","isAllyAction":true,"isInProgress":true}]],
            "timer":{"phase":"BAN_PICK","adjustedTimeLeftInPhase":$left}}""",
    )

    @Test
    fun aRepeatedSampleCannotBuyTimeOrBuzzTwice() {
        val timeline = DraftTimeline()
        var alerts = 0
        val first = timeline.sample(sample(3, 12_000), 1000) { alerts++ }
        val again = timeline.sample(sample(3, 12_000), 5000) { alerts++ }
        assertEquals(13_000L, first.deadlineMs)
        assertEquals(first.deadlineMs, again.deadlineMs)
        assertEquals(10_000L, timeline.sample(sample(3, 4000), 6000) { alerts++ }.deadlineMs)
        assertEquals(1, alerts)

        val next = timeline.sample(sample(4, 12_000), 11_000) { alerts++ }
        assertEquals(23_000L, next.deadlineMs)
        assertEquals(2, alerts)
        timeline.sample(sample(3, 12_000, game = 43), 25_000) { alerts++ }
        assertEquals(3, alerts)
    }
}
