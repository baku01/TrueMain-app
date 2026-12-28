//! Keeps the app attached to whatever client is running.
//!
//! The client's port and token change on every launch, and the player is free
//! to close and reopen it under us. So this is a loop, not a connection: it
//! rediscovers, reconnects, and pushes a fresh state each time, rather than
//! requiring the app to be restarted after the client is.
//!
//! A session can also come from a **tape** instead of a client — see
//! `lcu::tape` for why, and `desktop/README.md` for how. Both paths derive the
//! state through the same `AppState::apply`, so a replay cannot drift from the
//! live path.
//!
//! While the phase is `InProgress` a session also reads the running game
//! (`game.rs`): live, by polling the game's own API; from a tape, by playing
//! the game readings it recorded. Either way the readings go through the same
//! `live_client::GameFeed`.

use std::collections::VecDeque;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use lcu::tape::{Played, Reading, Recorder, Tape};
use lcu::{ChampSelectSession, ChampionMastery, CurrentSummoner, GameflowPhase, LcuClient, Lobby};
use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, oneshot};

use shell_state::{AppState, Screen};

use crate::game::Poller;
use crate::record::SharedClient;
use crate::sync::{MutexExt, RwLockExt};

/// The event the frontend listens on.
pub const STATE_EVENT: &str = "lcu://state";

/// How long to wait before looking for the client again. Long enough not to
/// spin on a machine where League is simply not installed, short enough that
/// launching the game feels like it connects immediately.
const RECONNECT_DELAY: Duration = Duration::from_secs(2);
/// After this many looks without a client (about half a minute), look less
/// often: finding it starts a process (`ps`, PowerShell on Windows), and a
/// player who has not opened League is not waiting on the app.
const QUICK_LOOKS: u32 = 15;
const IDLE_RECONNECT_DELAY: Duration = Duration::from_secs(5);

/// Write every reading of the live session to this path.
const RECORD_VAR: &str = "TRUEMAIN_LCU_RECORD";
/// Play this tape instead of looking for a client.
const REPLAY_VAR: &str = "TRUEMAIN_LCU_REPLAY";
/// How fast to play it. `1` is real time, `0` skips every wait.
const SPEED_VAR: &str = "TRUEMAIN_LCU_REPLAY_SPEED";

pub type SharedState = Arc<Mutex<AppState>>;

/// Whether this run plays a tape rather than following a client.
pub(crate) fn replaying() -> bool {
    std::env::var_os(REPLAY_VAR).is_some()
}

pub(crate) fn publish(app: &AppHandle, shared: &SharedState, next: AppState) {
    let in_game = in_game(&next);
    crate::overlay::follow(app, in_game);
    // Hold the lock only to swap; emitting under it would let a slow listener
    // block the LCU stream.
    {
        let mut guard = shared.lock_or_recover();
        *guard = next.clone();
    };
    // The loading screen's roster is read off the phase (#1753).
    crate::loading::follow(app, &next);
    let _ = app.emit(STATE_EVENT, next);
    // After the state, so the game page is open before its board fills — and
    // a game that ended is cleared on the same publish that left the phase.
    crate::game::follow(app, in_game);
}

/// Whether the game should be read: the screen the phase calls for is the
/// game's, by the same rule that opens that screen.
fn in_game(state: &AppState) -> bool {
    state.screen() == Screen::InGame
}

/// Whether the item sets written for a draft are done with, as Blitz clears
/// its own: the game they were for ended, or the champion select left without
/// one (a dodge, a player who did not lock) — the next draft writes its own.
/// The moment `itemsets::clear_after_game` takes them out.
fn builds_expired(before: GameflowPhase, after: GameflowPhase) -> bool {
    use GameflowPhase::*;
    match before {
        InProgress => after != InProgress,
        ChampSelect => matches!(after, None | Lobby | Matchmaking | ReadyCheck),
        _ => false,
    }
}

/// How long a supervisor that panicked waits before it starts again.
const RESTART_DELAY: Duration = Duration::from_secs(2);

/// [`run`], started again whenever it panics: one bad reading must not leave
/// the app detached from the client until it is restarted. A run that ends
/// on its own (a tape played out) is not restarted.
pub async fn keep_running(app: AppHandle, shared: SharedState, client: SharedClient) {
    loop {
        let run = tokio::spawn(run(app.clone(), shared.clone(), client.clone()));
        match run.await {
            Ok(()) => return,
            Err(error) if error.is_panic() => {
                tracing::error!(%error, "the supervisor panicked, restarting it");
                tokio::time::sleep(RESTART_DELAY).await;
            }
            Err(error) => {
                tracing::error!(%error, "the supervisor was cancelled");
                return;
            }
        }
    }
}

/// Run until the app exits.
pub async fn run(app: AppHandle, shared: SharedState, client: SharedClient) {
    // Development only: a champion select played by hand on the dev server's
    // simulator page stands in for the client (`sim.rs`).
    #[cfg(debug_assertions)]
    if let Ok(url) = std::env::var(crate::sim::SIM_VAR) {
        crate::sim::run(&app, &shared, &url).await;
        return;
    }

    if let Some(path) = std::env::var_os(REPLAY_VAR) {
        // A tape stands in for the client, so there is nothing to reconnect to:
        // this plays once and leaves the last state on screen to be looked at.
        match replay(&app, &shared, Path::new(&path)).await {
            Ok(()) => tracing::info!("tape finished; its last state stays on screen"),
            Err(error) => tracing::error!(%error, "could not play the tape"),
        }
        return;
    }

    let mut misses: u32 = 0;
    // The empty state is published when the state on screen is not already
    // it, not on every look: each publish reaches every window.
    let idle = serde_json::to_value(AppState::default()).ok();
    let mut first = true;
    loop {
        match attach(&app, &shared, &client).await {
            Ok(()) => {
                tracing::info!("client disconnected, waiting for it to come back");
                misses = 0;
            }
            Err(error) => {
                tracing::debug!(%error, "no client yet");
                misses = misses.saturating_add(1);
            }
        }

        let current = serde_json::to_value(&*shared.lock_or_recover()).ok();
        if first || current != idle {
            publish(&app, &shared, AppState::default());
        }
        first = false;
        let delay = if misses > QUICK_LOOKS {
            IDLE_RECONNECT_DELAY
        } else {
            RECONNECT_DELAY
        };
        tokio::time::sleep(delay).await;
    }
}

/// Start the socket and REST together, then drain events in arrival order.
async fn attach(app: &AppHandle, shared: &SharedState, lent: &SharedClient) -> lcu::Result<()> {
    let client = Arc::new(LcuClient::connect().await?);
    // Lent to the commands that read the client on demand (the dashboard's
    // record) for as long as this session lasts, and taken back however it ends.
    let _lent = Lent::new(lent, client.clone());
    let mut recorder = open_recorder();

    // Keep the REST session alive across failed handshakes. Once subscribed,
    // a disconnect ends the session as usual and rediscovery takes over.
    let (sender, mut receiver) = mpsc::channel(64);
    let credentials = client.credentials().clone();
    let (ready, subscribed) = oneshot::channel();
    let stream = tokio::spawn(async move {
        let mut ready = Some(ready);
        let mut misses = 0u32;
        loop {
            let result = lcu::events::stream_subscribed(
                credentials.clone(), &lcu::uri::FOLLOWED, sender.clone(), &mut ready,
            ).await;
            if ready.is_none() || sender.is_closed() {
                break result;
            }
            misses = misses.saturating_add(1);
            let delay = if misses > QUICK_LOOKS { IDLE_RECONNECT_DELAY } else { RECONNECT_DELAY };
            tokio::select! {
                _ = sender.closed() => break result,
                _ = tokio::time::sleep(delay) => {}
            }
        }
    });
    let mut buffered = VecDeque::new();
    let (phase, summoner, session, lobby) = tokio::join!(
        first_phase(
            &mut receiver, &mut buffered, subscribed, client.gameflow_phase(),
            || {
                tokio::spawn(crate::ready_check::follow(app.clone(), client.clone()));
            },
        ),
        client.current_summoner(),
        client.champ_select_session(),
        client.lobby(),
    );
    let (initial, subscription) = phase;
    // If the socket won after a session update, reduce the whole prefix
    // through its first phase before exposing the initial snapshot.
    let mut draining = subscription.is_none() && !buffered.is_empty();
    let phase = if draining { GameflowPhase::None } else { initial.unwrap_or(GameflowPhase::None) };
    let mut echo = if subscription.is_some() { initial } else { None };
    // Empty whenever the app attached before the player logged in — the usual
    // order. Not an error: the login pushes `CURRENT_SUMMONER`, which fills it.
    let summoner = summoner
        .inspect_err(|error| tracing::debug!(%error, "no summoner yet"))
        .ok();
    let session = session.ok().flatten();
    // A queue with no champion select (Swiftplay) picks in the lobby: an app
    // started there would otherwise show no pick until the player changed one.
    let lobby = lobby.ok().flatten();

    if let Some(recorder) = &mut recorder {
        // Recorded from the parsed models rather than the raw bodies: the app
        // only ever reads these fields, and everything else the client returns
        // — puuids, account ids, the rest of the lobby's names — has no reason
        // to be written to disk.
        record_reading(recorder, |data| Reading::Phase { data }, &phase);
        if let Some(summoner) = &summoner {
            record_reading(recorder, |data| Reading::Summoner { data }, summoner);
        }
        record_reading(recorder, |data| Reading::Session { data }, &session);
    }

    let mut state = AppState {
        connected: true,
        phase,
        draft: session.map(|session| session.draft_state()),
        lobby: lobby.as_ref().and_then(Lobby::lobby_state),
        ..AppState::default()
    };
    state.set_summoner(summoner.as_ref().filter(|s| !s.game_name.is_empty()));
    // Only when a player is already logged in; otherwise the login event
    // triggers the same read in the loop below. Before the first publish, so
    // the draft never opens on an empty pool that fills a moment later.
    let mut mastery_read_for = None;
    refresh_pool(&client, &mut state, &mut mastery_read_for, &mut recorder).await;
    if let (Some(recorder), Some(lobby)) = (&mut recorder, &lobby) {
        // Recorded as the event it stands in for, the parsed model as its
        // body: a replay derives the picks through the same `apply`, with no
        // reading kind of its own. Only the local member's slots go in here;
        // the lobby's live events that follow are kept whole, as champion
        // select's session events are.
        let wrap = |data: serde_json::Value| Reading::Event {
            uri: lcu::uri::LOBBY.to_string(),
            event_type: "Update".to_string(),
            data,
        };
        record_reading(recorder, wrap, lobby);
    }
    if !draining {
        publish(app, shared, state.clone());
    }

    // A push already proves that the subscription opened. Otherwise bridge
    // just the handshake gap, then read once more on a quiet socket.
    let rest = client.as_ref();
    let sample = move |signal, delay| {
        Box::pin(startup_phase(signal, move || rest.gameflow_phase(), delay))
    };
    let delay = if initial.is_none() { Duration::ZERO } else { RECONNECT_DELAY };
    let mut reconcile = subscription.map(|signal| sample(signal, delay));
    let mut failed = initial.is_none();

    // The game's readings come back here rather than being applied by the
    // poll, so this loop stays the one place a session's readings are
    // recorded. Dropped with this session, which stops the poll.
    let (game_sender, mut game_readings) = mpsc::channel(4);
    let mut poller = Poller::default();
    poller.follow(in_game(&state), &game_sender);

    loop {
        let (event, synthetic) = tokio::select! {
            biased;
            event = async {
                match buffered.pop_front() {
                    Some(event) => Some(event),
                    None => receiver.recv().await,
                }
            } => (event, false),
            (signal, phase) = async { reconcile.as_mut().unwrap().await }, if reconcile.is_some() => {
                reconcile = signal.map(|signal| sample(signal, RECONNECT_DELAY));
                let next = match phase {
                    Ok(phase) => phase,
                    Err(error) if failed => {
                        stream.abort();
                        poller.stop();
                        return Err(error);
                    }
                    Err(_) => {
                        failed = true;
                        continue;
                    }
                };
                failed = false;
                let Some(event) = phase_change(state.phase, next) else {
                    continue;
                };
                (Some(event), true)
            },
            Some(payload) = game_readings.recv() => {
                if let Some(recorder) = &mut recorder {
                    recorder.write(Reading::Game { data: payload.clone() });
                }
                crate::game::ingest(app, &payload);
                continue;
            }
        };
        let Some(event) = event else { break };
        if !synthetic && event.uri == lcu::uri::GAMEFLOW_PHASE {
            reconcile = None;
        }
        let effects = apply_event(&mut state, &event, synthetic, &mut echo);
        let mut changed = effects.changed;
        if effects.clear {
            tokio::spawn(crate::itemsets::clear_after_game(client.clone()));
        }
        // A match found: accepted for the player if they asked for it (`ready_check`).
        if effects.ready && !draining {
            tokio::spawn(crate::ready_check::follow(app.clone(), client.clone()));
        }

        // Recorded before the `changed` test: an event the state ignores today
        // is still part of what the client sent, and a tape that dropped it
        // could not be used to investigate why it was ignored. Only the
        // endpoints the app acts on are kept — the client's socket also carries
        // the player's friends, chat and notifications.
        if let Some(recorder) = &mut recorder {
            if effects.record {
                recorder.write(Reading::Event {
                    uri: event.uri.clone(),
                    event_type: event.event_type.clone(),
                    data: event.data.clone(),
                });
            }
        }

        // After the event is recorded, so a tape keeps the login ahead of the
        // read it triggered — the order a replay hands readings out in.
        changed |= refresh_pool(&client, &mut state, &mut mastery_read_for, &mut recorder).await;

        if draining {
            if !buffered.is_empty() {
                continue;
            }
            draining = false;
            changed = true;
        }
        if changed {
            publish(app, shared, state.clone());
            poller.follow(in_game(&state), &game_sender);
        }
    }

    poller.stop();
    // The sender belongs to the stream, so a closed channel means it ended.
    match stream.await {
        Ok(Err(error)) => Err(error),
        _ => Ok(()),
    }
}

/// A push beating the GET is the first phase, even if the GET would
/// already see the last of several queued transitions.
async fn first_phase(
    receiver: &mut mpsc::Receiver<lcu::LcuEvent>,
    buffered: &mut VecDeque<lcu::LcuEvent>,
    subscribed: oneshot::Receiver<()>,
    read: impl std::future::Future<Output = lcu::Result<GameflowPhase>>,
    on_ready: impl FnOnce(),
) -> (Option<GameflowPhase>, Option<oneshot::Receiver<()>>) {
    tokio::pin!(read);
    let (phase, signal) = loop {
        tokio::select! {
            biased;
            Some(event) = receiver.recv(), if buffered.len() < 64 => {
                if event.uri == lcu::uri::GAMEFLOW_PHASE {
                    let phase = GameflowPhase::from_client_value(&event.data.to_string());
                    if !buffered.is_empty() {
                        buffered.push_back(event);
                    }
                    break (Some(phase), None);
                }
                buffered.push_back(event);
            },
            phase = &mut read => break (phase.ok(), Some(subscribed)),
        }
    };
    // Neither mastery nor the WebSocket may consume the player's answer window.
    if phase == Some(GameflowPhase::ReadyCheck) {
        on_ready();
    }
    (phase, signal)
}

struct Effects {
    changed: bool,
    ready: bool,
    clear: bool,
    record: bool,
}

fn apply_event(
    state: &mut AppState,
    event: &lcu::LcuEvent,
    synthetic: bool,
    echo: &mut Option<GameflowPhase>,
) -> Effects {
    let before = state.phase;
    let changed = state.apply(event);
    // Suppress only the first matching push after a GET. Keep all other
    // raw readings, including a later repeat from the client itself.
    let mut record = lcu::uri::FOLLOWED.contains(&event.uri.as_str());
    if synthetic {
        *echo = Some(state.phase);
    } else if event.uri == lcu::uri::GAMEFLOW_PHASE {
        record &= echo.take() != Some(state.phase);
    }
    Effects {
        changed,
        ready: before != state.phase && state.phase == GameflowPhase::ReadyCheck,
        clear: builds_expired(before, state.phase),
        record,
    }
}

/// Sample only while REST is the sole source of phase changes. A push
/// cancels this future, including a GET still waiting for its response.
async fn startup_phase<F>(
    mut subscribed: oneshot::Receiver<()>,
    mut read: impl FnMut() -> F,
    delay: Duration,
) -> (Option<oneshot::Receiver<()>>, lcu::Result<GameflowPhase>)
where
    F: std::future::Future<Output = lcu::Result<GameflowPhase>>,
{
    let sample = tokio::select! {
        biased;
        _ = &mut subscribed => None,
        phase = async {
            tokio::time::sleep(delay).await;
            read().await
        } => Some(phase),
    };
    match sample {
        Some(phase) => (Some(subscribed), phase),
        None => (None, Ok(retry_phase(read, RECONNECT_DELAY).await)),
    }
}

async fn retry_phase<F>(
    mut read: impl FnMut() -> F,
    delay: Duration,
) -> GameflowPhase
where
    F: std::future::Future<Output = lcu::Result<GameflowPhase>>,
{
    loop {
        match read().await {
            Ok(phase) => return phase,
            Err(_) => tokio::time::sleep(delay).await,
        }
    }
}

/// A missed transition takes the same path as a push, including recording,
/// the ready check and cleanup. A matching GET must not repeat those effects.
fn phase_change(before: GameflowPhase, next: GameflowPhase) -> Option<lcu::LcuEvent> {
    (before != next).then(|| lcu::LcuEvent {
        uri: lcu::uri::GAMEFLOW_PHASE.into(),
        event_type: "Update".into(),
        data: serde_json::json!(next),
    })
}

/// The attached client, lent to the on-demand commands until dropped.
struct Lent<'a>(&'a SharedClient);

impl<'a> Lent<'a> {
    fn new(slot: &'a SharedClient, client: Arc<LcuClient>) -> Self {
        *slot.write_or_recover() = Some(client);
        Self(slot)
    }
}

impl Drop for Lent<'_> {
    fn drop(&mut self) {
        *self.0.write_or_recover() = None;
    }
}

/// Read the player's pool when `AppState::wants_mastery` says it is due — once
/// per Riot ID. Returns whether the state changed.
///
/// Awaited inside the event loop rather than spawned: it runs once per login,
/// the events that arrive meanwhile wait in the channel, and a spawned read
/// could land after a relog and hand one account the other's pool.
async fn refresh_pool(
    client: &LcuClient,
    state: &mut AppState,
    read_for: &mut Option<String>,
    recorder: &mut Option<Recorder>,
) -> bool {
    if !state.wants_mastery(read_for.as_deref()) {
        return false;
    }
    read_for.clone_from(&state.riot_id);

    // A failed read is an empty pool, not a failed attach: the draft works
    // without it and only ranks less personally.
    let mastery = client
        .champion_mastery()
        .await
        .inspect_err(|error| tracing::debug!(%error, "no champion mastery"))
        .unwrap_or_default();
    if let Some(recorder) = recorder {
        record_reading(recorder, |data| Reading::Mastery { data }, &mastery);
    }
    state.set_mastery(&mastery);
    // The pool was empty for the rule to fire, so it moved only if it filled.
    !state.champion_pool.is_empty()
}

/// One session read from a tape: open on its first reading, then deliver its
/// events and game readings with the pacing they were recorded at.
async fn replay(app: &AppHandle, shared: &SharedState, path: &Path) -> lcu::Result<()> {
    let tape = Tape::load(path)?;
    let initial = tape.initial();

    let mut state = AppState {
        // A tape only exists because a client was there when it was recorded.
        connected: true,
        phase: initial
            .phase
            .and_then(|data| serde_json::from_value(data).ok())
            .unwrap_or(GameflowPhase::None),
        draft: initial
            .session
            .and_then(|data| serde_json::from_value::<ChampSelectSession>(data).ok())
            .map(|session| session.draft_state()),
        ..AppState::default()
    };
    let summoner = initial
        .summoner
        .and_then(|data| serde_json::from_value::<CurrentSummoner>(data).ok());
    state.set_summoner(summoner.as_ref());

    // The live rule decides when a pool is read; the tape only stands in for
    // the client's answers, handed out in the order they were recorded. A tape
    // recorded before the app read mastery has none, and replays with an empty
    // pool.
    let mut masteries = initial.mastery.into_iter().chain(tape.later_masteries());
    let mut mastery_read_for = None;
    if state.wants_mastery(None) {
        mastery_read_for.clone_from(&state.riot_id);
        state.set_mastery(&tape_mastery(masteries.next()));
    }
    publish(app, shared, state.clone());

    let speed = replay_speed();
    let timeline = tape.timeline();
    tracing::info!(readings = timeline.len(), speed, "playing a tape");

    for (gap, played) in timeline {
        if speed > 0.0 {
            tokio::time::sleep(gap.div_f64(speed)).await;
        }
        let event = match played {
            Played::Event(event) => event,
            // What the live poll would have handed over at this moment; the
            // feed ignores it unless the phase says a game runs, as live.
            Played::Game(payload) => {
                crate::game::ingest(app, &payload);
                continue;
            }
        };
        let mut changed = state.apply(&event);
        if state.wants_mastery(mastery_read_for.as_deref()) {
            mastery_read_for.clone_from(&state.riot_id);
            state.set_mastery(&tape_mastery(masteries.next()));
            changed |= !state.champion_pool.is_empty();
        }
        if changed {
            publish(app, shared, state.clone());
        }
    }

    Ok(())
}

fn tape_mastery(data: Option<serde_json::Value>) -> Vec<ChampionMastery> {
    data.and_then(|data| serde_json::from_value(data).ok())
        .unwrap_or_default()
}

fn open_recorder() -> Option<Recorder> {
    let path = std::env::var_os(RECORD_VAR)?;
    match Recorder::create(&path) {
        Ok(recorder) => {
            tracing::info!(path = ?path, "recording this session");
            Some(recorder)
        }
        // Recording is a development aid: failing to start one must not stop
        // the app from attaching to the client.
        Err(error) => {
            tracing::error!(%error, path = ?path, "could not start recording");
            None
        }
    }
}

fn record_reading<T: serde::Serialize>(
    recorder: &mut Recorder,
    wrap: impl FnOnce(serde_json::Value) -> Reading,
    value: &T,
) {
    match serde_json::to_value(value) {
        Ok(data) => recorder.write(wrap(data)),
        Err(error) => tracing::warn!(%error, "could not record a reading"),
    }
}

/// `1` is the pace the tape was recorded at; `0` plays it with no waits at all,
/// which is how a scenario is opened on its end state.
fn replay_speed() -> f64 {
    std::env::var(SPEED_VAR)
        .ok()
        .and_then(|raw| raw.parse::<f64>().ok())
        .filter(|speed| *speed >= 0.0)
        .unwrap_or(1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn ready_check_precedes_a_slow_handshake_and_its_echo_is_not_a_second_offer() {
        use GameflowPhase::*;
        let (ready, subscribed) = oneshot::channel();
        let (sender, mut receiver) = mpsc::channel(4);
        let mut buffered = VecDeque::new();
        let mut accepts = 0;
        let (initial, pending) = tokio::time::timeout(
            Duration::from_secs(2),
            first_phase(
                &mut receiver, &mut buffered, subscribed,
                std::future::ready(Ok(ReadyCheck)), || accepts += 1,
            ),
        ).await.unwrap();
        let mut state = AppState { connected: true, phase: initial.unwrap(), ..AppState::default() };
        let mut echo = initial;
        assert_eq!(state.phase, ReadyCheck);
        assert_eq!(accepts, 1);
        // The first handshake hasn't succeeded. REST still sees the same offer.
        let (pending, same) = startup_phase(
            pending.unwrap(), || std::future::ready(Ok(ReadyCheck)), Duration::ZERO,
        ).await;
        assert!(phase_change(state.phase, same.unwrap()).is_none());
        ready.send(()).unwrap();
        let (done, phase) = startup_phase(
            pending.unwrap(), || std::future::ready(Ok(Lobby)), Duration::ZERO,
        ).await;
        assert!(done.is_none());
        let exit = phase_change(state.phase, phase.unwrap()).unwrap();
        let effects = apply_event(&mut state, &exit, true, &mut echo);
        assert!(effects.record && effects.changed && !effects.ready);
        sender.send(exit).await.unwrap();
        let push = receiver.recv().await.unwrap();
        let repeated = apply_event(&mut state, &push, false, &mut echo);
        assert!(!repeated.record && !repeated.changed && !repeated.ready);
        assert_eq!(state.phase, Lobby);
    }

    #[tokio::test]
    async fn a_match_found_during_handshake_is_followed_once() {
        use GameflowPhase::*;
        let (ready, subscribed) = oneshot::channel();
        let mut state = AppState { phase: Matchmaking, ..AppState::default() };
        let mut echo = Some(Matchmaking);
        let (pending, phase) = startup_phase(
            subscribed, || std::future::ready(Ok(ReadyCheck)), Duration::ZERO,
        ).await;
        let found = phase_change(state.phase, phase.unwrap()).unwrap();
        let effects = apply_event(&mut state, &found, true, &mut echo);
        assert!(effects.ready && effects.record);
        ready.send(()).unwrap();
        let (done, phase) = startup_phase(
            pending.unwrap(), || std::future::ready(Ok(ReadyCheck)), Duration::ZERO,
        ).await;
        assert!(done.is_none());
        assert!(phase_change(state.phase, phase.unwrap()).is_none());
        let repeated = apply_event(&mut state, &found, false, &mut echo);
        assert!(!repeated.ready && !repeated.record && !repeated.changed);
    }

    #[tokio::test]
    async fn a_first_phase_push_follows_the_draft_update_that_preceded_it() {
        use GameflowPhase::*;
        let (sender, mut receiver) = mpsc::channel(4);
        let mut buffered = VecDeque::new();
        sender.send(lcu::LcuEvent {
            uri: lcu::uri::CHAMP_SELECT_SESSION.into(),
            event_type: "Update".into(),
            data: serde_json::json!({ "localPlayerCellId": 1 }),
        }).await.unwrap();
        sender.send(phase_change(ChampSelect, InProgress).unwrap()).await.unwrap();
        let (initial, pending) = first_phase(
            &mut receiver, &mut buffered, oneshot::channel().1,
            std::future::ready(Ok(InProgress)), || {},
        ).await;
        assert_eq!(initial, Some(InProgress));
        assert!(pending.is_none());
        let mut state = AppState::default();
        assert!(state.apply(&buffered.pop_front().unwrap()));
        assert!(state.draft.is_some());
        assert!(state.apply(&buffered.pop_front().unwrap()));
        assert_eq!(state.phase, InProgress);
        assert!(state.draft.is_none());
    }

    #[tokio::test]
    async fn a_quiet_socket_recovers_from_a_failed_phase_read() {
        let mut replies = [
            Err(lcu::Error::Transport("transient".into())),
            Ok(GameflowPhase::InProgress),
        ].into_iter();
        let phase = retry_phase(
            || std::future::ready(replies.next().unwrap()),
            Duration::ZERO,
        ).await;
        assert_eq!(phase, GameflowPhase::InProgress);
    }

    #[test]
    fn a_phase_read_and_its_echo_have_one_set_of_effects_in_either_order() {
        use GameflowPhase::*;
        for get_first in [true, false] {
            let mut state = AppState { phase: Matchmaking, ..AppState::default() };
            let mut echo = Option::None;
            let mut counts = (0, 0, 0);
            for next in [ReadyCheck, InProgress, Lobby] {
                let push = phase_change(state.phase, next).unwrap();
                for synthetic in [get_first, !get_first] {
                    if synthetic && phase_change(state.phase, next).is_none() {
                        continue;
                    }
                    let effects = apply_event(&mut state, &push, synthetic, &mut echo);
                    counts.0 += effects.record as usize;
                    counts.1 += effects.ready as usize;
                    counts.2 += effects.clear as usize;
                }
            }
            assert_eq!(counts, (3, 1, 1));
            let repeat = phase_change(InProgress, Lobby).unwrap();
            assert!(apply_event(&mut state, &repeat, false, &mut echo).record);
        }
    }

    #[tokio::test]
    async fn a_game_read_before_mastery_is_cleared_once_even_if_stats_are_skipped() {
        use GameflowPhase::*;
        let (sender, mut receiver) = mpsc::channel(4);
        let mut buffered = VecDeque::new();
        let (initial, subscription) = first_phase(
            &mut receiver, &mut buffered, oneshot::channel().1, std::future::ready(Ok(InProgress)), || {},
        ).await;
        assert!(subscription.is_some());
        let mut state = AppState { phase: initial.unwrap(), ..AppState::default() };
        let mut echo = initial;
        // While the other GETs are running, the client goes straight to the lobby.
        let event = phase_change(InProgress, Lobby).unwrap();
        sender.send(event.clone()).await.unwrap();
        sender.send(event).await.unwrap();
        let first = receiver.recv().await.unwrap();
        let second = receiver.recv().await.unwrap();
        assert!(apply_event(&mut state, &first, false, &mut echo).clear);
        assert!(!apply_event(&mut state, &second, false, &mut echo).clear);
        assert_eq!(state.phase, Lobby);
    }

    #[tokio::test]
    async fn the_initial_read_keeps_a_round_trip_through_ready_check() {
        use GameflowPhase::*;
        let (sender, mut receiver) = mpsc::channel(4);
        let mut buffered = VecDeque::new();
        let mut unrelated = phase_change(Lobby, Matchmaking).unwrap();
        unrelated.uri = lcu::uri::LOBBY.into();
        sender.send(unrelated).await.unwrap();
        for next in [Matchmaking, ReadyCheck, Matchmaking] {
            sender.send(phase_change(Lobby, next).unwrap()).await.unwrap();
        }
        let (initial, subscription) = first_phase(
            &mut receiver, &mut buffered, oneshot::channel().1, std::future::ready(Ok(Matchmaking)), || {},
        ).await;
        assert_eq!(initial, Some(Matchmaking));
        assert!(subscription.is_none());
        let mut state = AppState::default();
        let mut echo = Option::None;
        let lobby = buffered.pop_front().unwrap();
        assert_eq!(lobby.uri, lcu::uri::LOBBY);
        apply_event(&mut state, &lobby, false, &mut echo);
        let first = buffered.pop_front().unwrap();
        assert!(apply_event(&mut state, &first, false, &mut echo).changed);
        assert_eq!(state.phase, Matchmaking);
        for next in [ReadyCheck, Matchmaking] {
            let event = receiver.recv().await.unwrap();
            let effects = apply_event(&mut state, &event, false, &mut echo);
            assert!(effects.record && effects.changed);
            assert_eq!(effects.ready, next == ReadyCheck);
            assert_eq!(state.phase, next);
        }
    }

    #[test]
    fn reconciliation_enters_and_leaves_once_even_if_the_push_follows() {
        use GameflowPhase::*;
        let mut state = AppState { connected: true, ..AppState::default() };
        for phase in [ReadyCheck, ChampSelect, InProgress, EndOfGame] {
            let event = phase_change(state.phase, phase).unwrap();
            assert!(state.apply(&event));
            assert_eq!(in_game(&state), phase == InProgress);
            assert!(phase_change(state.phase, phase).is_none());
            assert!(!state.apply(&event));
        }
    }

    #[test]
    fn the_item_sets_go_when_their_game_ends_or_the_draft_leaves_without_one() {
        use GameflowPhase::*;
        assert!(builds_expired(InProgress, WaitingForStats));
        assert!(builds_expired(InProgress, EndOfGame));
        assert!(builds_expired(InProgress, Lobby));
        assert!(builds_expired(InProgress, Reconnect));
        assert!(builds_expired(ChampSelect, Lobby));
        assert!(builds_expired(ChampSelect, Matchmaking));
        assert!(!builds_expired(ChampSelect, InProgress));
        assert!(!builds_expired(ChampSelect, Unknown));
        assert!(!builds_expired(InProgress, InProgress));
        assert!(!builds_expired(WaitingForStats, EndOfGame));
        assert!(!builds_expired(Lobby, ChampSelect));
    }
}
