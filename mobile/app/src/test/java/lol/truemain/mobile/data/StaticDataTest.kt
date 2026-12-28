package lol.truemain.mobile.data

import java.io.File
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class StaticDataTest {
    @get:Rule val folder = TemporaryFolder()
    private var version = "1.0.0"
    private var missing = ""
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val path = request.url.pathSegments.last()
        if (missing == "*" || path == missing) throw IOException("offline")
        val json = when (path) {
            "versions.json" -> """["$version"]"""
            "champion.json" -> """{"data":{"Ahri":{"key":"103","name":"Ahri"}}}"""
            "summoner.json" -> """{"data":{"Flash":{"key":"4"}}}"""
            "runesReforged.json" -> """[{"id":8100,"slots":[]}]"""
            "item.json" -> """{"data":{"1001":{"name":"Boots"}}}"""
            else -> throw IOException("optional data unavailable")
        }
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200)
            .message("OK").body(json.toResponseBody()).build()
    }.build()

    @Test
    fun interruptedUpgradeLeavesTheLastCompleteSetAvailableOffline() = runBlocking {
        val cache = folder.root
        val marker = File(cache, "static/version.json")
        assertEquals(version, StaticData(http, cache, this).load()?.version)
        version = "2.0.0"
        missing = "item.json"
        assertEquals("1.0.0", StaticData(http, cache, this).load()?.version)
        assertEquals("\"1.0.0\"", marker.readText())
        missing = "*"
        assertEquals("Ahri", StaticData(http, cache, this).load()?.championName(103))
        // Repair the view even if a previous client already advanced the marker too soon.
        marker.writeText("\"2.0.0\"")
        val source = StaticData(http, cache, this)
        val previews = mutableListOf<String>()
        val observer = launch(Dispatchers.Unconfined) {
            source.preview.collect { data -> if (data != null) previews.add(data.version) }
        }
        try {
            assertEquals("1.0.0", source.load()?.version)
            assertEquals("1.0.0", source.data.value?.version)
            assertTrue(previews.isEmpty())
        } finally {
            observer.cancelAndJoin()
        }
    }

    @Test
    fun firstLoadCanShowChampionsBeforeTheRestAndRetry() = runBlocking {
        val source = StaticData(http, folder.root, this)
        missing = "summoner.json"
        assertNull(source.load())
        assertTrue(source.failed.value)
        assertEquals("Ahri", source.preview.value?.championName(103))
        assertFalse(File(folder.root, "static/version.json").exists())
        // A syntactically valid cache file without usable spell IDs must be fetched again.
        val champion = File(folder.root, "static").listFiles()!!.single { it.name.startsWith("champion-") }
        File(champion.parentFile, champion.name.replaceFirst("champion-", "summoner-"))
            .writeText("""{"data":{"Flash":{}}}""")
        missing = ""
        assertNotNull(source.load())
        assertFalse(source.failed.value)
        assertEquals(version, source.data.value?.version)
        assertNull(source.preview.value)
    }
}
