package lol.truemain.mobile.screens

import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasStateDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import coil3.EventListener
import coil3.ImageLoader
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.ErrorResult
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureRoboImage
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import lol.truemain.mobile.R
import lol.truemain.mobile.TrueMainApp
import lol.truemain.mobile.data.GameData
import lol.truemain.mobile.lcu.get
import lol.truemain.mobile.lcu.list
import lol.truemain.mobile.lcu.long
import lol.truemain.mobile.link.LinkResponse
import lol.truemain.mobile.link.LinkState
import lol.truemain.mobile.link.PcInfo
import lol.truemain.mobile.session.Session
import lol.truemain.mobile.ui.Tab
import lol.truemain.mobile.ui.TrueMainRoot
import lol.truemain.mobile.ui.draft.BenchPanel
import lol.truemain.mobile.ui.draft.Draft
import lol.truemain.mobile.ui.draft.rememberDraftActions
import lol.truemain.mobile.ui.draft.spellsFor
import lol.truemain.mobile.ui.theme.Tm
import lol.truemain.mobile.ui.theme.TrueMainTheme
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Every screen of the app rendered to a PNG on the JVM, with the client's
 * answers faked at the link (`LinkClient.fake`) and the real Data Dragon,
 * Community Dragon and truemain.lol over the network. Written to
 * `mobile/screenshots/`.
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi", application = TrueMainApp::class)
class ScreenshotTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val app: TrueMainApp get() = ApplicationProvider.getApplicationContext()
    private val graph get() = app.graph
    private val answers = ConcurrentHashMap<String, JsonElement>()
    private val images = ImageWatch()

    private val pc = LinkState.Open(PcInfo(name = "BATTLESTATION", addresses = listOf("192.168.1.42:47615")), "192.168.1.42:47615")

    @Before
    fun setUp() {
        SingletonImageLoader.setUnsafe(
            ImageLoader.Builder(app)
                .components { add(OkHttpNetworkFetcherFactory(callFactory = { graph.http })) }
                .allowHardware(false)
                .eventListener(images)
                .build(),
        )
        graph.link.fake = { method, path, _ ->
            if (method == "GET") {
                answers[path.substringBefore('?')]?.let { LinkResponse(200, it) } ?: LinkResponse(404, JsonNull)
            } else {
                LinkResponse(204, JsonNull)
            }
        }
        checkNotNull(runBlocking { withTimeout(90_000) { graph.staticData.load() } }) { "Data Dragon did not load" }
        compose.mainClock.autoAdvance = false
    }

    @After
    fun tearDown() {
        graph.link.fake = null
    }

    @Test
    fun connect() {
        show()
        awaitFrames("scan button") { hasText(app.getString(R.string.connect_scan)).exists() }
        capture("01-connect")
    }

    @Test
    fun home() {
        connected("None")
        show()
        settle(hasText("Faker#KR1"), hasText("Victory"))
        capture("02-home")
    }

    /** The desktop on Catppuccin Latte: the phone turns light with it. */
    @Test
    fun homeLatte() {
        connected("None", Session.THEME to Fixtures.latte)
        show()
        settle(hasText("Faker#KR1"), hasText("Victory"))
        capture("02b-home-latte")
    }

    /** The desktop on Catppuccin Mocha with the mauve accent. */
    @Test
    fun draftMocha() {
        connected("ChampSelect", Session.THEME to Fixtures.mocha, *draft(locked = false))
        show()
        settle(hasText("Lock in Ahri"))
        capture("07b-draft-pick-mocha")
    }

    @Test
    fun playQueues() {
        connected("None")
        show()
        settle()
        compose.onNode(hasText("Play")).performClick()
        awaitFrames("Ranked Solo/Duo queue") { hasText("Ranked Solo/Duo").exists() }
        capture("03-play-queues")
    }

    @Test
    fun playLobby() {
        connected("Matchmaking", Session.LOBBY to Fixtures.lobby, Session.SEARCH to Fixtures.searching)
        show()
        settle(hasText("Ranked Flex"))
        capture("04-play-lobby")
        scrollTo(hasText("Leave the queue"))
        capture("05-play-lobby-queue")
    }

    @Test
    fun readyCheck() = recordReadyCheck("06-ready-check")

    @Test
    @Config(qualifiers = "w891dp-h411dp-land-xxhdpi")
    fun readyCheckLandscape() = recordReadyCheck("06b-ready-check-landscape")

    @Test
    @Config(qualifiers = "w800dp-h360dp-land-xxhdpi", fontScale = 1.3f)
    fun readyCheckShortLandscape() {
        val fake = checkNotNull(graph.link.fake)
        graph.link.fake = { method, path, body ->
            if (method == "POST" && path == "${Session.READY_CHECK}/accept") LinkResponse(500, JsonNull)
            else fake(method, path, body)
        }
        recordReadyCheck("06c-ready-check-360dp")
        compose.onNode(hasText("Accept")).performClick()
        val error = hasText(app.getString(R.string.error_generic))
        awaitFrames("ready check error after failed accept") { error.exists() }
        captureScreen("06d-ready-check-360dp-error")
        compose.onNode(error).assertIsDisplayed()
        assertReadyActions()
    }

    @Test
    fun readyCheckOverHistory() {
        connected("None")
        val detail = Fixtures.history()["games"].list("games").first()
        answers["/lol-match-history/v1/games/${detail.long("gameId")}"] = detail
        show()
        val victory = hasText("Victory") and hasClickAction()
        settle(victory)
        compose.onAllNodes(victory).onFirst().performClick()
        val close = hasContentDescription(app.getString(R.string.history_close))
        settle(close)
        compose.onNode(close).assertIsDisplayed()

        showReadyCheck()
        captureScreen("06e-ready-check-over-history")
        assertReadyActions()
        compose.onNode(close).assertDoesNotExist()

        answers[Session.GAMEFLOW_PHASE] = Fixtures.phase("Matchmaking")
        answers.remove(Session.READY_CHECK)
        runBlocking { graph.session.refresh(Session.GAMEFLOW_PHASE) }
        awaitFrames("ready check dismissed") { !hasText("Accept").exists() }
        settle(close)
        compose.onNode(hasText("Accept")).assertDoesNotExist()
        compose.onNode(close).assertIsDisplayed()
        captureScreen("06f-history-restored")
    }

    private fun recordReadyCheck(name: String) {
        connected(
            "ReadyCheck",
            Session.LOBBY to Fixtures.lobby,
            Session.SEARCH to Fixtures.found,
        )
        show()
        settle()
        if (app.resources.configuration.fontScale > 1f) assertTabLabelsFit()
        showReadyCheck()
        captureScreen(name)
        assertReadyActions()
    }

    // Start the real session deadline only after the underlying screen and its images have settled.
    private fun showReadyCheck() {
        answers[Session.GAMEFLOW_PHASE] = Fixtures.phase("ReadyCheck")
        answers[Session.READY_CHECK] = Fixtures.readyCheck
        runBlocking {
            graph.session.refresh(Session.GAMEFLOW_PHASE)
            graph.session.refresh(Session.READY_CHECK)
        }
        awaitFrames("ready check Accept button") { hasText("Accept").exists() }
    }

    private fun assertReadyActions() {
        val minimum = 48 * app.resources.displayMetrics.density
        for (label in listOf("Accept", "Decline")) {
            val bounds = compose.onNode(hasText(label) and hasClickAction()).assertIsDisplayed().fetchSemanticsNode().boundsInRoot
            assertTrue("$label must have a 48 dp target", bounds.width >= minimum && bounds.height >= minimum)
        }
    }

    @Test
    fun draftPick() {
        connected("ChampSelect", *draft(locked = false))
        show()
        settle(hasText("Lock in Ahri"))
        capture("07-draft-pick")
        scrollTo(hasText("Your team", ignoreCase = true))
        capture("08-draft-pick-teams")
        compose.onNode(hasContentDescription("Your team banned Yasuo", substring = true)).assertExists()
        compose.onNode(hasContentDescription("The enemy team banned Draven", substring = true)).assertExists()
    }

    @Test
    fun draftLocked() {
        connected("ChampSelect", *draft(locked = true))
        answers["/lol-champ-select/v1/skin-carousel-skins"] = Fixtures.skinCarousel
        show()
        settle(hasText("Apply these runes"), timeout = 60_000)
        capture("09-draft-locked")
        scrollTo(hasText("Choose a skin"))
        compose.onNode(hasText("Choose a skin")).performClick()
        settle(hasText("K/DA Ahri"))
        captureScreen("10-draft-skins")
        compose.onNode(hasText("K/DA Ahri") and hasClickAction()).assertExists()
        answers[Session.CHAMP_SELECT] = Fixtures.champSelect(locked = true, skin = 103085)
        runBlocking { graph.session.refresh(Session.CHAMP_SELECT) }
        val ruby = hasText("Ruby") and hasClickAction()
        awaitFrames("Ruby chroma selected") { (ruby and SemanticsMatcher.expectValue(SemanticsProperties.Selected, true)).exists() }
        compose.onNode(ruby).assertIsSelected()
        val locked = hasStateDescription(app.getString(R.string.draft_skin_locked))
        compose.onNode(hasText("Obsidian") and hasClickAction() and locked).assertIsNotSelected()
    }

    @Test
    fun benchBeforeCatalogue() = checkBenchLabel("Champion 103")

    @Test
    @Config(qualifiers = "pt-rBR-w411dp-h891dp-xxhdpi")
    fun benchBeforeCataloguePortuguese() = checkBenchLabel("Campeão 103")

    private fun checkBenchLabel(fallback: String) {
        val catalogue = mutableStateOf<GameData?>(null)
        val draft = Draft.of(Fixtures.champSelect(locked = false)).copy(bench = listOf(103))
        val snackbar = SnackbarHostState()
        compose.setContent {
            TrueMainTheme { BenchPanel(draft, catalogue.value, rememberDraftActions(snackbar)) }
        }
        awaitFrames("clickable $fallback on bench") { (hasText(fallback) and hasClickAction()).exists() }
        compose.onNode(hasText(fallback) and hasClickAction()).assertIsDisplayed()
        val loaded = checkNotNull(graph.staticData.data.value)
        check(loaded.championName(103) == "Ahri") { "Missing Ahri in the loaded catalogue" }
        compose.runOnIdle { catalogue.value = loaded }
        awaitFrames("clickable Ahri on bench") { (hasText("Ahri") and hasClickAction()).exists() }
        awaitFrames("$fallback removed from bench") { !hasText(fallback).exists() }
        compose.onNode(hasText("Ahri") and hasClickAction()).assertIsDisplayed()
        compose.onNode(hasText(fallback)).assertDoesNotExist()
    }

    @Test
    fun draftTradesAndPages() {
        val pages = JsonArray(Fixtures.runePages.jsonArray.take(2).map {
            JsonObject(it.jsonObject + ("name" to JsonPrimitive("Default")))
        })
        connected(
            "ChampSelect", *draft(locked = true),
            Session.CHAMP_SELECT to Fixtures.champSelect(locked = true, withTrades = true),
            Session.RUNE_PAGES to pages,
        )
        show()
        settle(hasText("Pages"))
        for (action in listOf("Accept", "Decline")) {
            compose.onNode(hasContentDescription("$action, Trade champions, Oner (Lee Sin)") and hasClickAction()).assertExists()
        }
        compose.onNode(hasContentDescription("Ask, Trade champions, Jinx") and hasClickAction()).assertExists()
        scrollTo(hasText("Pages"))
        compose.onNode(hasText("Pages")).performClick()
        val first = hasContentDescription("Default, Domination, Electrocute", substring = true) and hasClickAction()
        val second = hasContentDescription("Default, Sorcery, Arcane Comet", substring = true) and hasClickAction()
        awaitFrames("Domination page") { first.exists() }
        awaitFrames("Sorcery page") { second.exists() }
        compose.onNode(first).assertIsSelected()
        compose.onNode(second).assertIsNotSelected()
    }

    @Test
    @Config(qualifiers = "w891dp-h411dp-land-xxhdpi")
    fun spellsLandscape() {
        openSpells()
        captureScreen("10b-spells-landscape")
        val d = compose.onNode(hasContentDescription("Key D, Flash") and hasClickAction())
        val keyF = hasContentDescription("Key F, Ignite") and hasClickAction()
        val f = compose.onNode(keyF)
        d.assertIsSelected()
        f.assertIsNotSelected().performClick()
        awaitFrames("F selected") { (keyF and SemanticsMatcher.expectValue(SemanticsProperties.Selected, true)).exists() }
        f.assertIsSelected()
        d.assertIsNotSelected()
    }

    @Test
    @Config(qualifiers = "w480dp-h320dp-land-xxhdpi", fontScale = 1.3f)
    fun spellsScrollAndDismiss() {
        openSpells()
        val key = hasContentDescription("Key D, Flash") and hasClickAction()
        val sheet = compose.onNode(verticalList and hasScrollAction() and hasAnyDescendant(key))
        val range = sheet.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange]
        assertTrue(range.maxValue() > 0f)
        sheet.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, range.maxValue()) }
        awaitFrames("bottom of spell list") { range.value() == range.maxValue() }
        val last = spellsFor(checkNotNull(graph.staticData.data.value), "CLASSIC").last()
        compose.onNode(hasText(last.name) and hasClickAction()).assertIsDisplayed()
        captureScreen("10c-spells-last")

        val bottom = range.value()
        sheet.performTouchInput { swipeDown(startY = height * 0.25f, endY = height * 0.4f, durationMillis = 450L) }
        awaitFrames("spell list scrolled back from the bottom") { range.value() < bottom }
        // Let the swipe finish before checking that it did not dismiss the sheet.
        compose.mainClock.advanceTimeBy(500)
        sheet.assertIsDisplayed()
        assertTrue(range.value() < bottom)
        sheet.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, -range.maxValue()) }
        awaitFrames("top of spell list") { range.value() == 0f }
        compose.onNode(key).assertIsDisplayed()
        sheet.performTouchInput { swipeDown(durationMillis = 150L) }
        awaitFrames("spell sheet dismissed") { !key.exists() }
        compose.onNode(key).assertDoesNotExist()
    }

    private fun openSpells() {
        connected("ChampSelect", *draft(locked = true))
        show()
        val change = hasText("Change spells")
        settle(change)
        scrollTo(change)
        compose.onNode(change).performClick()
        settle(hasText("Flash"))
    }

    @Test
    fun game() {
        connected("InProgress", Session.GAME to Fixtures.game)
        show()
        settle(hasText("Faker"))
        capture("11-game")
        scrollTo(hasText("Lehends"))
        capture("12-game-red-side")
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-port-xxhdpi", fontScale = 1.3f)
    fun buildsLargeFont() {
        connected("None")
        show()
        settle()
        compose.onNode(hasText("Builds")).performClick()
        settle(hasText("Patch", substring = true), timeout = 60_000)
        capture("13b-builds-320dp-font-1.3")
        assertTabLabelsFit()
        val row = hasClickAction() and hasText("Win") and hasText("Pick") and hasText("Ban")
        compose.onAllNodes(row).onFirst().assertIsDisplayed()
    }

    private fun assertTabLabelsFit() {
        val tab = SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab)
        for (item in Tab.entries) {
            val label = app.getString(item.label)
            val node = compose.onNode(hasText(label) and hasAnyAncestor(tab), useUnmergedTree = true)
            assertFalse("Clipped navigation label: $label", node.labelClipped(label))
        }
    }

    @Test
    fun builds() {
        connected("None")
        show()
        settle()
        compose.onNode(hasText("Builds")).performClick()
        settle(hasText("Patch", substring = true), timeout = 60_000)
        capture("13-builds-tier-list")
        compose.onNode(hasSetTextAction()).performTextInput("Ahri")
        // The tier row, not the search field that also reads "Ahri".
        val ahri = hasText("Ahri") and hasText("games", substring = true) and hasClickAction()
        awaitFrames("filtered Ahri tier row") { ahri.exists() }
        compose.onAllNodes(ahri).onFirst().performClick()
        settle(hasText("Games analysed"), timeout = 60_000)
        capture("14-builds-champion")
        scrollTo(hasText("Core build", ignoreCase = true))
        capture("15-builds-champion-items")
    }

    private fun draft(locked: Boolean): Array<Pair<String, JsonElement>> = arrayOf(
        Session.CHAMP_SELECT to Fixtures.champSelect(locked),
        Session.GAMEFLOW_SESSION to Fixtures.gameflowSession,
        Session.CURRENT_RUNE_PAGE to Fixtures.currentRunePage,
        Session.RUNE_PAGES to Fixtures.runePages,
    )

    /** The link open on a PC whose client is in [phase], with [state] as the client's current answers. */
    private fun connected(phase: String, vararg state: Pair<String, JsonElement>) {
        answers[Session.APP_STATE] = Fixtures.appState
        answers[Session.GAMEFLOW_PHASE] = Fixtures.phase(phase)
        answers["/lol-summoner/v1/current-summoner"] = Fixtures.summoner
        answers["/lol-ranked/v1/current-ranked-stats"] = Fixtures.ranked
        answers["/lol-match-history/v1/products/lol/current-summoner/matches"] = Fixtures.history()
        answers["/lol-game-queues/v1/queues"] = Fixtures.queues
        state.forEach { (uri, body) -> answers[uri] = body }
        graph.link.showState(pc)
        runBlocking { Session.FOLLOWED.forEach { graph.session.refresh(it) } }
        // The fake GET has already returned, and there is no composition yet.
        val actual = graph.session.phase.value
        assertTrue("Expected fixture phase $phase, got $actual", actual == phase)
    }

    /**
     * Scrolls the screen's vertical list until [matcher]'s node is near its top (or the list ends).
     * `performScrollTo` refuses a clock driven by hand; the semantics scroll only needs frames.
     */
    private fun scrollTo(matcher: SemanticsMatcher) {
        val list = compose.onAllNodes(hasScrollAction() and verticalList).onFirst()
        val top = list.fetchSemanticsNode().boundsInRoot.top
        val target = compose.onAllNodes(matcher).onFirst().fetchSemanticsNode().positionInRoot.y
        val margin = 16 * app.resources.displayMetrics.density
        list.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, target - top - margin) }
        settle()
    }

    private val verticalList = SemanticsMatcher("scrolls vertically") { SemanticsProperties.VerticalScrollAxisRange in it.config }

    /** Drawn as `MainActivity` draws: in the theme the desktop sent (`ThemeStore`). */
    private fun show() {
        compose.setContent {
            val colors by graph.theme.colors.collectAsState()
            TrueMainTheme(colors) {
                // The window's own background, which the test activity lacks.
                Box(Modifier.fillMaxSize().background(Tm.colors.bg)) { TrueMainRoot() }
            }
        }
    }

    private fun SemanticsMatcher.exists(): Boolean =
        compose.onAllNodes(this).fetchSemanticsNodes().isNotEmpty()

    // Local transitions need only the manually driven Compose clock.
    private fun awaitFrames(condition: String, ready: () -> Boolean) {
        val limit = 120
        var stable = 0
        repeat(limit) {
            compose.mainClock.advanceTimeByFrame()
            compose.waitForIdle()
            stable = if (ready()) stable + 1 else 0
            if (stable == 2) return
        }
        throw AssertionError("Still waiting for $condition after $limit Compose frames (stable=$stable/2)")
    }

    // Real network requests and Coil need wall time as well as Compose frames.
    private fun settle(vararg expected: SemanticsMatcher, timeout: Long = 30_000) {
        val deadline = System.nanoTime() + timeout * 1_000_000L
        var quiet = 0
        while (System.nanoTime() < deadline) {
            compose.mainClock.advanceTimeBy(100)
            compose.waitForIdle()
            Thread.sleep(30)
            if (images.loading.get() == 0 && expected.all { it.exists() }) {
                if (++quiet >= 20) return
            } else {
                quiet = 0
            }
        }
        val missing = expected.filterNot { it.exists() }.map { it.description }
        throw AssertionError(
            "After $timeout ms: missing=$missing, images loading=${images.loading.get()}, " +
                "stable checks=$quiet/20, failed images=${images.failed}",
        )
    }

    private fun file(name: String): String =
        File(System.getProperty("truemain.screenshots") ?: "build/screenshots", "$name.png").apply { parentFile?.mkdirs() }.path

    private fun capture(name: String) {
        compose.onRoot().captureRoboImage(file(name))
        println("screenshot $name: images failed so far=${images.failed}")
    }

    @OptIn(ExperimentalRoborazziApi::class)
    private fun captureScreen(name: String) {
        captureScreenRoboImage(file(name))
        println("screenshot $name: images failed so far=${images.failed}")
    }

    /** How many images are loading now, and which failed. */
    private class ImageWatch : EventListener() {
        val loading = AtomicInteger()
        val failed: MutableList<String> = java.util.Collections.synchronizedList(mutableListOf())

        override fun onStart(request: ImageRequest) {
            loading.incrementAndGet()
        }

        override fun onSuccess(request: ImageRequest, result: SuccessResult) {
            loading.decrementAndGet()
        }

        override fun onError(request: ImageRequest, result: ErrorResult) {
            loading.decrementAndGet()
            failed += "${request.data}: ${result.throwable.message}"
        }

        override fun onCancel(request: ImageRequest) {
            loading.decrementAndGet()
        }
    }
}
