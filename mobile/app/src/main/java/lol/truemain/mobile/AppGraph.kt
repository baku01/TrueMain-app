package lol.truemain.mobile

import android.content.Context
import android.os.VibrationEffect
import android.os.Vibrator
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import lol.truemain.mobile.data.StaticData
import lol.truemain.mobile.data.TrueMainApi
import lol.truemain.mobile.link.Discovery
import lol.truemain.mobile.link.LinkClient
import lol.truemain.mobile.session.Session
import lol.truemain.mobile.store.PairingStore
import lol.truemain.mobile.ui.theme.ThemeStore
import lol.truemain.mobile.update.AppUpdater
import okhttp3.OkHttpClient

/** The app's long-lived parts, made once with the process (`TrueMainApp`). */
class AppGraph(context: Context) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()
    val store = PairingStore(context)
    val discovery = Discovery(context, http)
    val link = LinkClient(store, discovery, http, scope)
    private val vibrator = context.getSystemService(Vibrator::class.java)
    private fun buzz(vararg pattern: Long) {
        scope.launch { vibrator?.vibrate(VibrationEffect.createWaveform(pattern, -1)) }
    }

    val session = Session(
        link, scope,
        onTurn = { buzz(0, 200, 120, 200) },
        onReady = { buzz(0, 300, 150, 300, 150, 500) },
    )
    val theme = ThemeStore(context, session, scope)
    val staticData = StaticData(http, context.cacheDir, scope)
    val api = TrueMainApi(http, staticData)
    val updater = AppUpdater(context, http, scope).apply { check(silent = true) }
}
