package lol.truemain.mobile.screens

import android.app.Application
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.lifecycle.lifecycleScope
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import lol.truemain.mobile.R
import lol.truemain.mobile.link.Discovery
import lol.truemain.mobile.link.LinkClient
import lol.truemain.mobile.link.LinkResponse
import lol.truemain.mobile.link.LinkState
import lol.truemain.mobile.link.PcInfo
import lol.truemain.mobile.session.Session
import lol.truemain.mobile.store.PairingStore
import lol.truemain.mobile.ui.ForgetConfirmation
import lol.truemain.mobile.ui.ReadyCheckHost
import lol.truemain.mobile.ui.ReadyCheckOverlay
import lol.truemain.mobile.ui.play.KickMember
import lol.truemain.mobile.ui.play.PlayActions
import lol.truemain.mobile.ui.theme.TrueMainTheme
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog

/** No app graph, network, real deadline or image loader. */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "w640dp-h360dp-land-xxhdpi", fontScale = 2f)
class ReadyCheckTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var ready by mutableStateOf(false)
    private var forget by mutableStateOf(false)
    private val reply = CompletableDeferred<Boolean>()
    private val sent = mutableListOf<String>()

    @Composable
    private fun Screen(content: @Composable () -> Unit = { BasicTextField(value = "Search", onValueChange = {}) }) {
        TrueMainTheme {
            ReadyCheckHost(
                end = if (ready) 12_000L else null,
                left = 9_000L,
                accepted = false,
                isOnline = true,
                send = {
                    sent.add(it)
                    reply.await()
                },
                dismissExpired = { error("Unexpected dismissal") },
            ) {
                content()
                if (forget) ForgetConfirmation(
                    onDismiss = { forget = false },
                    onConfirm = { error("Unexpected unpair") },
                )
            }
        }
    }

    private fun action(id: Int) = compose.onNode(hasText(compose.activity.getString(id)) and hasClickAction())

    private fun assertOnlyReadyWindow(expired: Boolean = false) {
        compose.onAllNodes(isDialog(), useUnmergedTree = true).assertCountEquals(1)
        compose.onNode(hasText(compose.activity.getString(R.string.confirm_unpair_title))).assertDoesNotExist()
        val minimum = 48 * compose.activity.resources.displayMetrics.density
        val actions = mutableListOf(R.string.ready_accept, R.string.ready_decline)
        if (expired) actions.add(R.string.ready_dismiss)
        for (id in actions) {
            val bounds = action(id).assertIsDisplayed().fetchSemanticsNode().boundsInRoot
            assertTrue("Clipped ready action: $bounds", bounds.width >= minimum && bounds.height >= minimum)
        }
        compose.runOnIdle {
            val dialog = checkNotNull(ShadowDialog.getLatestDialog())
            val flags = checkNotNull(dialog.window).attributes.flags
            assertTrue(flags and WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM != 0)
            assertEquals(0, flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        }
    }

    @Test
    fun zeroStillOffersBothAnswersAndOneTapPostsOnce() {
        val context = compose.activity.application
        val scope = compose.activity.lifecycleScope
        val http = OkHttpClient()
        val link = LinkClient(PairingStore(context), Discovery(context, http), http, scope)
        val open = LinkState.Open(PcInfo("PC"), "local")
        val check = Json.parseToJsonElement("""{"state":"InProgress","timer":12,"playerResponse":"None"}""")
        val session = Session(link, scope, now = { 0L })
        link.fake = { method, path, _ ->
            when {
                method == "POST" -> { sent.add(path); LinkResponse(204, JsonNull) }
                path == Session.READY_CHECK -> LinkResponse(200, check)
                path == Session.APP_STATE -> LinkResponse(200, Json.parseToJsonElement("""{"connected":true}"""))
                else -> LinkResponse(404, JsonNull)
            }
        }
        compose.runOnUiThread {
            link.showState(open)
            link.onEvent(Session.READY_CHECK, check)
        }
        compose.setContent { TrueMainTheme { ReadyCheckOverlay(session, open) {} } }
        assertOnlyReadyWindow(expired = true)
        compose.onNode(hasText(compose.activity.getString(R.string.ready_seconds, 0))).assertIsDisplayed()
        action(R.string.ready_accept).assertIsEnabled()
        action(R.string.ready_decline).assertIsEnabled()
        action(R.string.ready_dismiss).assertIsEnabled().performClick()
        action(R.string.ready_accept).assertDoesNotExist()
        compose.runOnIdle { link.onEvent(Session.READY_CHECK, check) }
        assertOnlyReadyWindow(expired = true)
        action(R.string.ready_decline).assertIsEnabled()
        assertTrue(sent.isEmpty())
        action(R.string.ready_accept).assertIsEnabled().performTouchInput { click() }
        compose.runOnIdle { assertEquals(listOf("${Session.READY_CHECK}/accept"), sent) }
    }

    @Test
    @Config(qualifiers = "w411dp-h891dp-port-xxhdpi", fontScale = 1f)
    fun aSuspendedKickCannotMoveToAnotherMemberOrSurviveLossOfPermission() {
        val context = compose.activity.application
        val scope = compose.activity.lifecycleScope
        val http = OkHttpClient()
        val link = LinkClient(PairingStore(context), Discovery(context, http), http, scope)
        link.fake = { method, path, _ ->
            if (method == "POST") sent.add(path)
            LinkResponse(204, JsonNull)
        }
        link.showState(LinkState.Open(PcInfo("PC"), "local"))
        val session = Session(link, scope)
        link.onEvent(Session.LOBBY, Json.parseToJsonElement("{}"))
        val actions = PlayActions(session, scope)
        val first = Json.parseToJsonElement("""{"summonerId":11,"gameName":"Ada"}""")
        val second = Json.parseToJsonElement("""{"summonerId":22,"gameName":"Bea"}""")
        var members by mutableStateOf(listOf(first, second))
        var canKick by mutableStateOf(true)
        compose.setContent {
            Screen {
                Row {
                    for (member in members) KickMember(member, canKick, actions)
                }
            }
        }
        val kick = hasContentDescription(compose.activity.getString(R.string.play_kick))
        compose.onAllNodes(kick)[0].performClick()
        compose.onNode(hasText(compose.activity.getString(R.string.confirm_kick_title, "Ada"))).assertExists()
        compose.runOnIdle { ready = true }
        assertOnlyReadyWindow()
        compose.runOnIdle { members = listOf(second) }
        compose.runOnIdle { ready = false }
        compose.onAllNodes(isDialog(), useUnmergedTree = true).assertCountEquals(0)
        compose.onNode(kick).performClick()
        val title = hasText(compose.activity.getString(R.string.confirm_kick_title, "Bea"))
        compose.onNode(title).assertExists()
        compose.runOnIdle { ready = true }
        assertOnlyReadyWindow()
        compose.runOnIdle { canKick = false }
        compose.runOnIdle { ready = false }
        compose.onNode(title).assertDoesNotExist()
        compose.runOnIdle { canKick = true }
        compose.onNode(title).assertDoesNotExist()
        assertTrue(sent.isEmpty())
        compose.onNode(kick).performClick()
        action(R.string.action_confirm).performClick()
        compose.runOnIdle { assertEquals(listOf("${Session.LOBBY}/members/22/kick"), sent) }
    }

    @Test
    fun suspendsExistingConfirmationAndRestoresItAfterwards() {
        forget = true
        compose.setContent { Screen() }
        val confirmation = hasText(compose.activity.getString(R.string.confirm_unpair_title))
        compose.onNode(confirmation).assertIsDisplayed()
        compose.runOnIdle { ready = true }
        assertOnlyReadyWindow()
        compose.runOnIdle { checkNotNull(ShadowDialog.getLatestDialog()).onBackPressed() }
        assertOnlyReadyWindow()
        assertTrue(sent.isEmpty())
        action(R.string.ready_decline).performTouchInput { click() }
        compose.runOnIdle {
            assertEquals(listOf("decline"), sent)
            reply.complete(true)
            ready = false
        }
        compose.onNode(confirmation).assertIsDisplayed()
    }

    @Test
    fun defersLateConfirmationAndKeepsBothActionsVisibleOnError() {
        compose.setContent { Screen() }
        val editor = compose.onNode(hasSetTextAction())
        editor.performClick().assertIsFocused()
        compose.runOnIdle { ready = true }
        assertOnlyReadyWindow()
        editor.assertIsNotFocused()
        compose.runOnIdle { forget = true }
        assertOnlyReadyWindow()
        reply.complete(false)
        action(R.string.ready_accept).performTouchInput { click() }
        compose.onNode(hasText(compose.activity.getString(R.string.error_generic))).assertExists()
        assertEquals(listOf("accept"), sent)
        assertOnlyReadyWindow()
        compose.runOnIdle { ready = false }
        compose.onNode(hasText(compose.activity.getString(R.string.confirm_unpair_title))).assertIsDisplayed()
    }

    @Test
    fun recreationKeepsOneRequestUntilItsResultArrives() {
        ready = true
        val scenario = compose.activityRule.scenario
        scenario.onActivity { activity -> activity.setContent { Screen() } }
        action(R.string.ready_accept).performClick()
        action(R.string.ready_decline).assertIsNotEnabled()
        scenario.recreate()
        scenario.onActivity { activity -> activity.setContent { Screen() } }
        assertOnlyReadyWindow()
        action(R.string.ready_accept).assertIsNotEnabled()
        action(R.string.ready_decline).assertIsNotEnabled()
        compose.runOnIdle { reply.complete(false) }
        compose.onNode(hasText(compose.activity.getString(R.string.error_generic))).assertExists()
        action(R.string.ready_accept).assertIsEnabled()
        assertEquals(listOf("accept"), sent)
    }
}
