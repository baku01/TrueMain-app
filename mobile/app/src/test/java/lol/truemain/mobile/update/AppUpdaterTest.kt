package lol.truemain.mobile.update

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdaterTest {
    @Test
    fun parsesValidManifest() {
        val raw = """
            {
              "versionCode": 142,
              "versionName": "0.3.142",
              "url": "https://github.com/baku01/TrueMain-app/releases/download/android-latest/TrueMain-Android.apk",
              "sha256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
              "notes": "Build abc123"
            }
        """.trimIndent()
        val info = AppUpdater.parseManifest(raw)!!
        assertEquals(142, info.versionCode)
        assertEquals("0.3.142", info.versionName)
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", info.sha256)
        assertEquals("Build abc123", info.notes)
    }

    @Test
    fun rejectsHttpOrMalformedManifest() {
        val httpOnly = """{"versionCode":10,"versionName":"0.3.10","url":"http://example.com/app.apk","sha256":"${"a".repeat(64)}"}"""
        assertNull(AppUpdater.parseManifest(httpOnly))
        assertNull(AppUpdater.parseManifest("not json"))
    }

    @Test
    fun requiresACompleteDigestAndChecksTheFileAgain() {
        val base = """{"versionCode":10,"versionName":"0.3.10","url":"https://example.com/app.apk"}""".dropLast(1)
        assertNull(AppUpdater.parseManifest("$base}"))
        for (digest in listOf("null", "\"\"", "\"deadbeef\"", "\"${"z".repeat(64)}\"")) {
            assertNull(AppUpdater.parseManifest("""$base,"sha256":$digest}"""))
        }
        val hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        val info = AppUpdater.parseManifest("""$base,"sha256":"${hash.uppercase()}"}""")!!
        val apk = File.createTempFile("truemain", ".apk")
        try {
            apk.writeText("abc")
            assertTrue(AppUpdater.matchesSha256(apk, info.sha256))
            apk.writeText("changed")
            assertFalse(AppUpdater.matchesSha256(apk, info.sha256))
        } finally {
            apk.delete()
        }
        assertFalse(AppUpdater.matchesSha256(apk, info.sha256))
    }

    @Test
    fun detectsNewerVersionCode() {
        assertTrue(AppUpdater.isNewer(101, 100))
        assertFalse(AppUpdater.isNewer(100, 100))
        assertFalse(AppUpdater.isNewer(99, 100))
    }
}
