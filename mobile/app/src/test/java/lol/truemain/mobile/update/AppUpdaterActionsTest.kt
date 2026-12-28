package lol.truemain.mobile.update

import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.job
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class AppUpdaterActionsTest {
    private val feed = "https://example.com/feed"
    private val hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    private fun manifest(code: Int) =
        """{"versionCode":$code,"versionName":"v$code","url":"https://example.com/app.apk","sha256":"$hash"}"""

    private class Installer(context: Context) : ContextWrapper(context) {
        var opened = 0
        override fun startActivity(intent: Intent) { opened++ }
    }

    private fun client(answer: (String) -> String) = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(200)
            .message("OK").body(answer(request.url.encodedPath).toResponseBody()).build()
    }.build()

    @Before fun setUp() = Dispatchers.setMain(Dispatchers.Unconfined)
    @After fun tearDown() = Dispatchers.resetMain()

    @Test
    fun dismissalInvalidatesAPendingSilentOffer() = runBlocking {
        val updater = AppUpdater(RuntimeEnvironment.getApplication(), client { manifest(14) }, this, feed, 1)
        updater.check()
        val silent = coroutineContext.job.children.single()
        updater.dismiss()
        silent.join()
        assertEquals(UpdateState.Idle, updater.state.value)
    }

    @Test
    fun lateSilentCheckCannotOfferASecondDownload() = runBlocking {
        val context = Installer(RuntimeEnvironment.getApplication())
        val started = CompletableDeferred<Unit>()
        val downloading = CompletableDeferred<Unit>()
        val releaseFeed = CountDownLatch(1)
        val releaseApk = CountDownLatch(1)
        val checks = AtomicInteger()
        val downloads = AtomicInteger()
        val http = client { path ->
            when {
                path == "/app.apk" -> {
                    downloads.incrementAndGet()
                    downloading.complete(Unit)
                    check(releaseApk.await(10, TimeUnit.SECONDS))
                    "abc"
                }
                checks.incrementAndGet() == 1 -> {
                    started.complete(Unit)
                    check(releaseFeed.await(10, TimeUnit.SECONDS))
                    manifest(12)
                }
                else -> manifest(11)
            }
        }
        val updater = AppUpdater(context, http, this, feed, 1)
        try {
            updater.check()
            val silent = coroutineContext.job.children.single()
            withTimeout(5000) { started.await() }
            updater.check(silent = false)
            val manual = coroutineContext.job.children.single { it !== silent }
            withTimeout(5000) { manual.join() }
            assertTrue(updater.state.value is UpdateState.Available)
            updater.downloadAndInstall(context)
            val download = coroutineContext.job.children.single { it !== silent }
            withTimeout(5000) { downloading.await() }
            releaseFeed.countDown()
            withTimeout(5000) { silent.join() }
            assertTrue(updater.state.value is UpdateState.Downloading)
            updater.downloadAndInstall(context)
            releaseApk.countDown()
            withTimeout(5000) { download.join() }
            assertEquals(1, downloads.get())
            assertEquals(1, context.opened)
            assertEquals(11, (updater.state.value as UpdateState.ReadyToInstall).info.versionCode)
        } finally {
            releaseFeed.countDown()
            releaseApk.countDown()
        }
    }

    @Test
    fun changingTheCachedFileAfterTheOfferNeverOpensTheInstaller() = runBlocking {
        val context = Installer(RuntimeEnvironment.getApplication())
        val apk = File(context.cacheDir, "updates/truemain-13.apk")
        apk.parentFile!!.mkdirs()
        apk.writeText("abc")
        try {
            val updater = AppUpdater(context, client { manifest(13) }, this, feed, 1)
            updater.check(silent = false)
            coroutineContext.job.children.single().join()
            assertTrue(updater.state.value is UpdateState.ReadyToInstall)
            apk.writeText("changed")
            updater.downloadAndInstall(context)
            coroutineContext.job.children.single().join()
            assertTrue(updater.state.value is UpdateState.Error)
            assertEquals(0, context.opened)
        } finally {
            apk.delete()
        }
    }
}
