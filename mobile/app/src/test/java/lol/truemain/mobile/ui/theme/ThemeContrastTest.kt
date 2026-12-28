package lol.truemain.mobile.ui.theme

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.lerp
import kotlin.math.pow
import kotlinx.serialization.json.Json
import lol.truemain.mobile.screens.Fixtures
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ThemeContrastTest {
    @Test
    fun localAndDesktopThemesMeetNormalTextContrast() {
        checkPalette(TmColors.TrueMainDark)
        checkPalette(TmColors.TrueMainLight)
        checkPalette(requireNotNull(TmColors.fromJson(Fixtures.latte)))
        checkPalette(requireNotNull(TmColors.fromJson(Fixtures.mocha)))
    }

    @Test
    fun incompleteDesktopTokensAreAdjustedAgainstTheReceivedSurfaces() {
        val light = parse("""{"light":true,"colors":{"pane":"#dce0e8","gold":"#ffff00","ally":null,"enemy":"oops"}}""")
        assertEquals(Color(0xFF3A5BDC), light.ally)
        assertEquals(Color(0xFFC81E34), light.enemy)
        checkPalette(light)
        checkPalette(parse("""{"light":false,"colors":{"bgAccented":"#373744","textDimmed":"#373744","dataBad":"#363644"}}"""))
    }

    @Test
    fun incompatibleFillsUseAReadablePaletteOfTheSameMode() {
        val dark = parse("""{"light":false,"colors":{"bg":"#666666"}}""")
        val light = parse("""{"light":true,"colors":{"pane":"#000000"}}""")
        checkPalette(dark)
        checkPalette(light)
        assertEquals(TmColors.TrueMainDark.forReading(), dark.forReading())
        assertEquals(TmColors.TrueMainLight.forReading(), light.forReading())
    }

    @Test
    fun completeDesktopThemesKeepTheirSurfaces() {
        for (json in listOf(Fixtures.latte, Fixtures.mocha)) {
            val source = requireNotNull(TmColors.fromJson(json))
            val resolved = source.forReading()
            assertEquals(source.bg, resolved.bg)
            assertEquals(source.pane, resolved.pane)
            assertEquals(source.bgAccented, resolved.bgAccented)
        }
    }

    @Test
    fun selectedTextFallsBackToPrimaryOnlyWhenTheMixFails() {
        val source = parse("""{"light":true,"colors":{"bg":"#cecece","primary":"#0b5700","textHighlighted":"#0000fa"}}""")
        val resolved = source.forReading()
        assertEquals(source.bg, resolved.bg)
        assertEquals(source.primary, resolved.primary)
        assertEquals(source.textHighlighted, resolved.textHighlighted)
        assertEquals(resolved.primary, resolved.selectedText)
        assertReadable(resolved.selectedText, resolved.softFill)
        checkPalette(source)

        val dark = TmColors.TrueMainDark.forReading()
        assertEquals(lerp(dark.primary, dark.textHighlighted, 0.25f), dark.selectedText)
    }

    @Test
    fun readableTextIsPreservedAndLowWinRatesStayNeutral() {
        val source = parse("""{"light":false,"colors":{"dataBad":"#6a6a74","textDimmed":"#7c8ba5","ally":"#6a88ff"}}""")
        val colors = source.forReading()
        assertEquals(source.text, colors.text)
        assertEquals(source.textHighlighted, colors.textHighlighted)
        assertTrue(colors.dataBad.red <= colors.dataBad.blue)
        checkPalette(source)
    }

    private fun parse(json: String) = requireNotNull(TmColors.fromJson(Json.parseToJsonElement(json)))

    private fun checkPalette(source: TmColors) = with(source.forReading()) {
        val surfaces = listOf(bg, bgMuted, bgElevated, bgAccented, pane, pane2)
        val labels = listOf(text, textMuted, textDimmed, textToned, textHighlighted, gold, dataBad, dataMid, dataGood, success, warning, error)
        for (surface in surfaces) {
            for (color in labels + listOf(primary, ally, enemy)) assertReadable(color, surface)
        }
        val header = primary.copy(alpha = 0.18f).compositeOver(pane)
        assertReadable(selectedText, softFill)
        for (color in labels + primary) {
            assertReadable(color, softFill)
            assertReadable(color, header)
        }
        assertReadable(primary, primary.copy(alpha = 0.14f).compositeOver(bg))
        assertReadable(enemy, enemy.copy(alpha = if (light) 0.12f else 0.20f).compositeOver(bg))
        for (tone in listOf(ally, enemy, textDimmed)) {
            val gradientStart = tone.copy(alpha = if (light) 0.10f else 0.13f).compositeOver(pane)
            assertReadable(tone, gradientStart)
            assertReadable(textDimmed, gradientStart)
        }
        for (fill in listOf(primary, enemy, gold, error)) assertReadable(textInverted, fill)
    }

    private fun assertReadable(foreground: Color, background: Color) {
        fun linear(channel: Float): Double {
            val c = channel.toDouble()
            return if (c <= 0.04045) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
        }
        fun luminance(c: Color) = 0.2126 * linear(c.red) + 0.7152 * linear(c.green) + 0.0722 * linear(c.blue)
        val a = luminance(foreground) + 0.05
        val b = luminance(background) + 0.05
        val ratio = maxOf(a, b) / minOf(a, b)
        assertTrue("$foreground on $background has contrast $ratio", ratio >= 4.5)
    }
}
