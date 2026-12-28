package lol.truemain.mobile.screens

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import lol.truemain.mobile.R
import lol.truemain.mobile.data.Champion
import lol.truemain.mobile.data.GameData
import lol.truemain.mobile.ui.builds.TierEntry
import lol.truemain.mobile.ui.builds.TierRow
import lol.truemain.mobile.ui.builds.stackTierRates
import lol.truemain.mobile.ui.components.percent
import lol.truemain.mobile.ui.theme.TrueMainTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(application = Application::class, sdk = [35], qualifiers = "en-rUS-w320dp-h640dp-port-xxhdpi", fontScale = 1.3f)
class TierRowTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun delayedCatalogueEnglish() = checkRow("Champion 20")

    @Test
    @Config(qualifiers = "pt-rBR-w320dp-h640dp-port-xxhdpi", fontScale = 1.3f)
    fun delayedCataloguePortuguese() = checkRow("Campeão 20")

    @Test
    fun aVisibleNodeWithAnEllipsizedNameStillFailsTheFitCheck() {
        val name = "Nunu & Willump"
        compose.setContent {
            TrueMainTheme {
                Text(name, Modifier.width(48.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        val node = compose.onNode(hasText(name), useUnmergedTree = true).assertIsDisplayed()
        assertTrue(node.labelClipped(name))
    }

    private fun checkRow(fallback: String) {
        val champion = Champion(20, "Nunu", "Nunu & Willump", "", emptyList())
        val data = mutableStateOf<GameData?>(null)
        val entry = TierEntry("A", champion.id, null, null, 0.527, 0.108, 0.031)
        compose.setContent {
            TrueMainTheme {
                Box(Modifier.padding(horizontal = 16.dp)) {
                    TierRow(
                        entry, data.value, showLane = false,
                        stacked = stackTierRates(320.dp, LocalDensity.current.fontScale),
                        portrait = { Box(Modifier.size(38.dp)) },
                        onClick = {},
                    )
                }
            }
        }
        // Separate assertion sites identify the field even in Gradle's short CI output.
        assertFalse(fallback, clipped(fallback))
        assertFalse("Missing games", clipped("—"))
        compose.runOnIdle {
            data.value = GameData("test", mapOf(champion.id to champion), emptyMap(), emptyMap(), emptyList(), emptyMap())
        }
        assertFalse(champion.name, clipped(champion.name))
        compose.onNode(hasText(fallback), useUnmergedTree = true).assertDoesNotExist()
        assertFalse("Win rate", clipped(percent(entry.winRate)))
        assertFalse("Pick rate", clipped(percent(entry.pickRate)))
        assertFalse("Ban rate", clipped(percent(entry.banRate)))
        assertFalse("Win label", clipped(compose.activity.getString(R.string.builds_win)))
        assertFalse("Pick label", clipped(compose.activity.getString(R.string.builds_pick)))
        assertFalse("Ban label", clipped(compose.activity.getString(R.string.builds_ban)))
    }

    private fun clipped(label: String) = compose.onNode(hasText(label), useUnmergedTree = true).labelClipped(label)
}

/** Semantics can rebuild a paragraph at the parent's width. Check the actual lines
 * and measure the same text against the visible bounds of this particular label. */
internal fun SemanticsNodeInteraction.labelClipped(label: String): Boolean {
    val bounds = assertIsDisplayed().fetchSemanticsNode().boundsInRoot
    val layouts = mutableListOf<TextLayoutResult>()
    performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
    val layout = layouts.single()
    val input = layout.layoutInput
    assertEquals(label, input.text.text)
    val width = minOf(layout.size.width, bounds.width.toInt())
    val height = minOf(layout.size.height, bounds.height.toInt())
    if (layout.lineCount == 0 || layout.getLineEnd(layout.lineCount - 1, visibleEnd = true) != label.length) return true
    for (line in 0 until layout.lineCount) {
        if (layout.isLineEllipsized(line)) return true
        if (layout.getLineLeft(line) < 0f || layout.getLineRight(line) > width) return true
        if (layout.getLineTop(line) < 0f || layout.getLineBottom(line) > height) return true
    }
    val measured = TextMeasurer(input.fontFamilyResolver, input.density, input.layoutDirection).measure(
        text = input.text,
        style = input.style,
        overflow = input.overflow,
        softWrap = input.softWrap,
        maxLines = input.maxLines,
        constraints = Constraints.fixed(width, height),
    )
    return measured.hasVisualOverflow
}
