package lol.truemain.mobile.ui

import android.os.SystemClock
import android.view.WindowManager
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.displayCutoutPadding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import lol.truemain.mobile.R
import lol.truemain.mobile.graph
import lol.truemain.mobile.lcu.str
import lol.truemain.mobile.link.LinkState
import lol.truemain.mobile.session.Session
import lol.truemain.mobile.ui.components.TmMark
import lol.truemain.mobile.ui.theme.Tm

internal val LocalReadyCheckVisible = compositionLocalOf { false }

/** Suspend only the secondary window. Its owner keeps the open flag and the editing state. */
@Composable
internal fun AppWindow(content: @Composable () -> Unit) {
    val holder = rememberSaveableStateHolder()
    if (!LocalReadyCheckVisible.current) holder.SaveableStateProvider("window", content)
}

/** Retain the running request and its result across Activity recreation. */
internal class ReadyResponse : ViewModel() {
    var pending by mutableStateOf<String?>(null)
        private set
    var failed by mutableStateOf(false)
        private set
    private var request: Job? = null
    private var generation: Long? = null

    fun sync(offer: Long?) {
        // Adjacent checks can share a deadline, and rotation can refresh the same estimate.
        if (offer == null || generation != offer) {
            request?.cancel()
            request = null
            pending = null
            failed = false
        }
        generation = offer
    }

    fun answer(action: String, send: suspend (String) -> Boolean) {
        if (pending != null) return
        pending = action
        failed = false
        request = viewModelScope.launch {
            val ok = send(action)
            ensureActive()
            failed = !ok
            pending = null
        }
    }
}

@Composable
internal fun ReadyCheckOverlay(content: @Composable () -> Unit) {
    val graph = LocalContext.current.graph
    val link by graph.link.state.collectAsState()
    ReadyCheckOverlay(graph.session, link, content)
}

@Composable
internal fun ReadyCheckOverlay(session: Session, link: LinkState, content: @Composable () -> Unit) {
    val check by session.state(Session.READY_CHECK).collectAsState()
    val deadline by session.readyDeadline.collectAsState()
    val generation by session.readyGeneration.collectAsState()
    val response = check.str("playerResponse") ?: "None"
    val visible = check.str("state") == "InProgress" && (response == "None" || response == "Accepted")
    val end = deadline.takeIf { visible }
    var left by remember(end) { mutableLongStateOf(((end ?: 0L) - SystemClock.elapsedRealtime()).coerceAtLeast(0L)) }
    LaunchedEffect(end) {
        if (end == null) return@LaunchedEffect
        while (left > 0) {
            delay(200)
            left = (end - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
        }
    }
    ReadyCheckHost(
        end = end,
        left = left,
        accepted = response == "Accepted",
        isOnline = link is LinkState.Open,
        send = { action -> session.act("POST", "${Session.READY_CHECK}/$action") },
        dismissExpired = { session.dismissExpiredReady(it) },
        generation = generation,
        content = content,
    )
}

@Composable
internal fun ReadyCheckHost(
    end: Long?,
    left: Long,
    accepted: Boolean,
    isOnline: Boolean,
    send: suspend (String) -> Boolean,
    dismissExpired: (Long) -> Unit,
    generation: Long = 0L,
    content: @Composable () -> Unit,
) {
    val response: ReadyResponse = viewModel { ReadyResponse() }
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val visible = end != null
    LaunchedEffect(visible, generation) { response.sync(generation.takeIf { visible }) }
    LaunchedEffect(visible) {
        if (visible) {
            keyboard?.hide()
            focus.clearFocus(force = true)
        }
    }
    CompositionLocalProvider(LocalReadyCheckVisible provides visible, content = content)
    if (end == null) return

    Dialog(
        onDismissRequest = {},
        properties = DialogProperties(
            dismissOnBackPress = false,
            dismissOnClickOutside = false,
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        // Keep this focusable window above the IME, including during the hide animation.
        val window = (LocalView.current.parent as DialogWindowProvider).window
        DisposableEffect(window) {
            window.addFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM)
            onDispose { window.clearFlags(WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM) }
        }
        val title = stringResource(R.string.ready_title)
        val primary = Tm.colors.primary
        val cardShape = RoundedCornerShape(16.dp)
        BoxWithConstraints(
            Modifier.fillMaxSize()
                .background(Tm.Ink950.copy(alpha = 0.90f))
                .systemBarsPadding()
                .displayCutoutPadding()
                .padding(12.dp),
            contentAlignment = Alignment.Center,
        ) {
            val compact = maxHeight < 480.dp
            val sideBySide = compact && maxWidth >= 360.dp
            val gap = if (compact) 8.dp else 16.dp
            Column(
                Modifier
                    .widthIn(max = 480.dp)
                    .fillMaxWidth()
                    .semantics { paneTitle = title }
                    .clip(cardShape)
                    .background(Tm.colors.pane)
                    .background(Brush.verticalGradient(0f to primary.copy(alpha = 0.16f), 0.45f to Color.Transparent))
                    .border(1.dp, primary.copy(alpha = 0.35f), cardShape)
                    .padding(if (compact) 12.dp else 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(gap),
            ) {
                // Measure the actions first. Only the information above them may scroll.
                Column(
                    Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(gap),
                ) {
                    if (!compact) TmMark(size = 28.dp)
                    Text(
                        title,
                        modifier = Modifier.semantics { heading() },
                        style = if (compact) MaterialTheme.typography.titleLarge else MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center,
                        color = Tm.Ink100,
                    )
                    ReadyTimer(left, compact)
                    val message = when {
                        !isOnline -> R.string.link_offline
                        response.failed -> R.string.error_generic
                        else -> null
                    }
                    if (message != null) {
                        Text(
                            stringResource(message),
                            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                            color = Tm.Red,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
                when {
                    accepted && left == 0L -> OutlinedButton(
                        onClick = { dismissExpired(end) },
                        shape = Tm.ButtonShape,
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) { Text(stringResource(R.string.ready_dismiss)) }
                    accepted -> Text(
                        stringResource(R.string.ready_accepted),
                        color = Tm.Success,
                        style = MaterialTheme.typography.bodyLarge,
                        fontWeight = FontWeight.SemiBold,
                    )
                    else -> ReadyActions(
                        sideBySide = sideBySide,
                        enabled = isOnline && response.pending == null,
                        pending = response.pending,
                        dismiss = if (left == 0L) ({ dismissExpired(end) }) else null,
                        onAnswer = { response.answer(it, send) },
                    )
                }
            }
        }
    }
}

@Composable
private fun ReadyTimer(left: Long, compact: Boolean) {
    val seconds = stringResource(R.string.ready_seconds, kotlin.math.ceil(left / 1000.0).toInt())
    if (compact) {
        Text(seconds, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Tm.Ink100)
        return
    }
    Box(
        Modifier.size(116.dp).border(1.dp, Tm.Gold.copy(alpha = 0.4f), CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator(
            progress = { (left.toFloat() / Session.READY_DURATION).coerceIn(0f, 1f) },
            color = Tm.Rose400,
            trackColor = Tm.Ink800,
            strokeWidth = 6.dp,
            strokeCap = StrokeCap.Round,
            modifier = Modifier.size(104.dp),
        )
        Text(seconds, fontFamily = Tm.DisplayFont, fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Tm.Ink100)
    }
}

@Composable
private fun ReadyActions(
    sideBySide: Boolean,
    enabled: Boolean,
    pending: String?,
    dismiss: (() -> Unit)?,
    onAnswer: (String) -> Unit,
) {
    val padding = PaddingValues(horizontal = if (sideBySide && dismiss != null) 6.dp else 12.dp, vertical = 8.dp)
    val accept: @Composable (Modifier) -> Unit = { modifier ->
        Button(
            shape = Tm.ButtonShape,
            onClick = { onAnswer("accept") },
            enabled = enabled,
            colors = ButtonDefaults.buttonColors(containerColor = Tm.Rose400, contentColor = Tm.colors.textInverted),
            modifier = modifier.heightIn(min = 50.dp),
            contentPadding = padding,
        ) {
            if (pending == "accept") {
                CircularProgressIndicator(Modifier.size(18.dp), color = Tm.colors.textInverted, strokeWidth = 2.dp)
                Spacer(Modifier.width(8.dp))
            }
            Text(stringResource(R.string.ready_accept), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
        }
    }
    val decline: @Composable (Modifier) -> Unit = { modifier ->
        OutlinedButton(
            shape = Tm.ButtonShape,
            onClick = { onAnswer("decline") },
            enabled = enabled,
            modifier = modifier.heightIn(min = 50.dp),
            contentPadding = padding,
        ) {
            if (pending == "decline") {
                CircularProgressIndicator(Modifier.size(16.dp), color = Tm.Ink300, strokeWidth = 2.dp)
                Spacer(Modifier.width(8.dp))
            }
            Text(stringResource(R.string.ready_decline), color = Tm.Ink300)
        }
    }
    val dismissButton: @Composable (Modifier) -> Unit = { modifier ->
        if (dismiss != null) {
            OutlinedButton(
                onClick = dismiss,
                enabled = pending == null,
                shape = Tm.ButtonShape,
                modifier = modifier.heightIn(min = 50.dp),
                contentPadding = padding,
            ) { Text(stringResource(R.string.ready_dismiss)) }
        }
    }
    if (sideBySide) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            accept(Modifier.weight(1f))
            dismissButton(Modifier.weight(1.15f))
            decline(Modifier.weight(1f))
        }
    } else {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            accept(Modifier.fillMaxWidth())
            decline(Modifier.fillMaxWidth())
            dismissButton(Modifier.fillMaxWidth())
        }
    }
}
