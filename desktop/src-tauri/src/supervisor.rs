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

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use lcu::tape::{Played, Reading, Recorder, Tape};
use lcu::{ChampSelectSession, ChampionMastery, CurrentSummoner, GameflowPhase, LcuClient, Lobby};
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;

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
        InProgress => matches!(after, WaitingForStats | PreEndOfGame | EndOfGame),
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

/// One client session: connect, take a first full reading, then follow events
/// until the socket closes.
async fn attach(app: &AppHandle, shared: &SharedState, lent: &SharedClient) -> lcu::Result<()> {
    let client = Arc::new(LcuClient::connect().await?);
    // Lent to the commands that read the client on demand (the dashboard's
    // record) for as long as this session lasts, and taken back however it ends.
    let _lent = Lent::new(lent, client.clone());
    let mut recorder = open_recorder();

    // Take a full reading before subscribing. Events only carry *changes*, so
    // an app started mid-champ-select would otherwise show nothing until the
    // next pick.
    let phase = client.gameflow_phase().await.unwrap_or(GameflowPhase::None);
    // Empty whenever the app attached before the player logged in — the usual
    // order. Not an error: the login pushes `CURRENT_SUMMONER`, which fills it.
    let summoner = client
        .current_summoner()
        .await
        .inspect_err(|error| tracing::debug!(%error, "no summoner yet"))
        .ok();
    let session = client.champ_select_session().await.ok().flatten();
    // A queue with no champion select (Swiftplay) picks in the lobby: an app
    // started there would otherwise show no pick until the player changed one.
    let lobby = client.lobby().await.ok().flatten();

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
    publish(app, shared, state.clone());
    // Attached while a match waits for its answer: it is as found now.
    if state.phase == GameflowPhase::ReadyCheck {
        tokio::spawn(crate::ready_check::follow(app.clone(), client.clone()));
    }

    let (sender, mut receiver) = mpsc::channel(64);
    let credentials = client.credentials().clone();
    let stream = tokio::spawn(async move { lcu::stream_events(credentials, sender).await });

    // The game's readings come back here rather than being applied by the
    // poll, so this loop stays the one place a session's readings are
    // recorded. Dropped with this session, which stops the poll.
    let (game_sender, mut game_readings) = mpsc::channel(4);
    let mut poller = Poller::default();
    poller.follow(in_game(&state), &game_sender);

    loop {
        let event = tokio::select! {
            event = receiver.recv() => event,
            Some(payload) = game_readings.recv() => {
                if let Some(recorder) = &mut recorder {
                    recorder.write(Reading::Game { data: payload.clone() });
                }
                crate::game::ingest(app, &payload);
                continue;
            }
        };
        let Some(event) = event else { break };
        let before = state.phase;
        let mut changed = state.apply(&event);
        if builds_expired(before, state.phase) {
            tokio::spawn(crate::itemsets::clear_after_game(client.clone()));
        }
        // A match found: accepted for the player if they asked for it (`ready_check`).
        if before != GameflowPhase::ReadyCheck && state.phase == GameflowPhase::ReadyCheck {
            tokio::spawn(crate::ready_check::follow(app.clone(), client.clone()));
        }

        // Recorded before the `changed` test: an event the state ignores today
        // is still part of what the client sent, and a tape that dropped it
        // could not be used to investigate why it was ignored. Only the
        // endpoints the app acts on are kept — the client's socket also carries
        // the player's friends, chat and notifications.
        if let Some(recorder) = &mut recorder {
            if lcu::uri::FOLLOWED.contains(&event.uri.as_str()) {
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

        if changed {
            publish(app, shared, state.clone());
            poller.follow(in_game(&state), &game_sender);
        }
    }

    poller.stop();
    // The channel closes only once the stream's task has ended, so this does
    // not wait. A socket that never opened is no session: answered as an
    // error, it counts as a look without a client and the reconnect slows
    // down, where an `Ok` would re-read the client every two seconds for as
    // long as its socket refuses.
    match stream.await {
        Ok(Err(error)) => Err(error),
        _ => Ok(()),
    }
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

    #[test]
    fn the_item_sets_go_when_their_game_ends_or_the_draft_leaves_without_one() {
        use GameflowPhase::*;
        assert!(builds_expired(InProgress, WaitingForStats));
        assert!(builds_expired(InProgress, EndOfGame));
        assert!(builds_expired(ChampSelect, Lobby));
        assert!(builds_expired(ChampSelect, Matchmaking));
        assert!(!builds_expired(ChampSelect, InProgress));
        assert!(!builds_expired(ChampSelect, Unknown));
        assert!(!builds_expired(InProgress, InProgress));
        assert!(!builds_expired(WaitingForStats, EndOfGame));
        assert!(!builds_expired(Lobby, ChampSelect));
    }
}
