package lol.truemain.mobile.screens

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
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
import org.junit.Assert.assertFalse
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
        assertFits(fallback)
        assertFits("—")
        compose.runOnIdle {
            data.value = GameData("test", mapOf(champion.id to champion), emptyMap(), emptyMap(), emptyList(), emptyMap())
        }
        assertFits(champion.name)
        for (rate in listOf(entry.winRate, entry.pickRate, entry.banRate)) assertFits(percent(rate))
        for (id in listOf(R.string.builds_win, R.string.builds_pick, R.string.builds_ban)) {
            assertFits(compose.activity.getString(id))
        }
    }

    private fun assertFits(label: String) {
        val layouts = mutableListOf<TextLayoutResult>()
        compose.onNode(hasText(label), useUnmergedTree = true)
            .assertIsDisplayed()
            .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { it(layouts) }
        assertFalse("Clipped text: $label", layouts.single().hasVisualOverflow)
    }
}
