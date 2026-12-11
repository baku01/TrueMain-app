//! The player's games past the client's twenty, read from Blitz for the pages
//! that read the whole record (`useDeepHistory`): each match and its timeline
//! are Riot's match-v5 shapes, hundreds of KB the two of them, and a page asks
//! for up to three hundred. The shell reads and reduces them here and hands
//! the webview each finished game (`PlayerGame`, the client's own shape) as it
//! lands, on a channel — never the raw answers.
//!
//! The reduction is `readHistoryGame` in `app/utils/deep-history.ts` (`gameOf`,
//! `withMarks`), step for step: the browser-only `npm run dev` still reads
//! through it, and `fixtures/blitz-history` holds what both make of the same
//! matches. The timeline's marks are read by the client's rule
//! (`lcu::marks`), as the JS port of it does.
//!
//! The answers go through `sources.rs` (its client, its allow-listed bases)
//! but not through its cache: a match is read once and kept as the game it
//! makes (`KEPT`), a few KB, rather than as the raw text that would churn the
//! sources' 32 MB.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Instant;

use lcu::detail::{GameTimeline, ParticipantFrame as LcuParticipantFrame, TimelineFrame};
use lcu::marks::marks_by_participant;
use lcu::record::{GameTeam, MultiKills};
use lcu::{GameParticipant, PlayerGame};
use serde::de::{self, Deserializer, Visitor};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tokio::task::JoinSet;

use crate::sync::MutexExt;

/// Matches read at once, as the webview read them (`useDeepHistory`): Blitz
/// is paced rather than fired a step at a time.
const GAMES_AT_ONCE: usize = 4;

/// A page reads at most `HISTORY_DEEP_CEILING` games (`usePlayerRecord.ts`):
/// more ids in one call are not one of its steps.
const MAX_IDS: usize = 300;

/// Reduced games kept, the oldest going first past it: a finished game never
/// changes, so one read this launch is not read again.
const KEPT: usize = 400;

const SUMMONERS_RIFT: i64 = 11;
const REMAKE_SECONDS: i64 = 300;

static GAMES: LazyLock<Mutex<HashMap<String, (Instant, PlayerGame)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// A number as JS reads one: `null` or absent is 0 (`?? 0`), a fraction is
/// cut — Riot's numbers are whole.
fn number<'de, D: Deserializer<'de>>(deserializer: D) -> Result<i64, D::Error> {
    Ok(optional_number(deserializer)?.unwrap_or(0))
}

fn optional_number<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<i64>, D::Error> {
    struct Number;
    impl<'de> Visitor<'de> for Number {
        type Value = Option<i64>;
        fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
            formatter.write_str("a number or null")
        }
        fn visit_i64<E: de::Error>(self, value: i64) -> Result<Self::Value, E> {
            Ok(Some(value))
        }
        fn visit_u64<E: de::Error>(self, value: u64) -> Result<Self::Value, E> {
            Ok(Some(i64::try_from(value).unwrap_or(i64::MAX)))
        }
        fn visit_f64<E: de::Error>(self, value: f64) -> Result<Self::Value, E> {
            Ok(Some(value as i64))
        }
        fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
            Ok(None)
        }
        fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
            Ok(None)
        }
    }
    deserializer.deserialize_any(Number)
}

/// A flag as JS reads one: `null` or absent is false.
fn flag<'de, D: Deserializer<'de>>(deserializer: D) -> Result<bool, D::Error> {
    Ok(Option::<bool>::deserialize(deserializer)?.unwrap_or(false))
}

/// What `gameOf` reads of Blitz's `match` answer (Riot's match-v5); the rest
/// of it is skipped as it is parsed.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct MatchAnswer {
    metadata: Option<MatchMetadata>,
    info: Option<MatchInfo>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct MatchMetadata {
    match_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct MatchInfo {
    #[serde(deserialize_with = "number")]
    game_creation: i64,
    #[serde(deserialize_with = "number")]
    game_duration: i64,
    #[serde(deserialize_with = "number")]
    queue_id: i64,
    #[serde(deserialize_with = "optional_number")]
    map_id: Option<i64>,
    participants: Option<Vec<Participant>>,
    teams: Option<Vec<MatchTeam>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Participant {
    puuid: Option<String>,
    riot_id_game_name: Option<String>,
    riot_id_tagline: Option<String>,
    #[serde(deserialize_with = "number")]
    champion_id: i64,
    #[serde(deserialize_with = "number")]
    team_id: i64,
    team_position: Option<String>,
    #[serde(deserialize_with = "number")]
    participant_id: i64,
    #[serde(deserialize_with = "flag")]
    win: bool,
    #[serde(deserialize_with = "number")]
    kills: i64,
    #[serde(deserialize_with = "number")]
    deaths: i64,
    #[serde(deserialize_with = "number")]
    assists: i64,
    #[serde(deserialize_with = "number")]
    summoner1_id: i64,
    #[serde(deserialize_with = "number")]
    summoner2_id: i64,
    #[serde(deserialize_with = "number")]
    item0: i64,
    #[serde(deserialize_with = "number")]
    item1: i64,
    #[serde(deserialize_with = "number")]
    item2: i64,
    #[serde(deserialize_with = "number")]
    item3: i64,
    #[serde(deserialize_with = "number")]
    item4: i64,
    #[serde(deserialize_with = "number")]
    item5: i64,
    #[serde(deserialize_with = "number")]
    item6: i64,
    #[serde(deserialize_with = "number")]
    champ_level: i64,
    #[serde(deserialize_with = "number")]
    total_damage_dealt_to_champions: i64,
    #[serde(deserialize_with = "number")]
    vision_score: i64,
    #[serde(deserialize_with = "number")]
    gold_earned: i64,
    #[serde(deserialize_with = "number")]
    total_minions_killed: i64,
    #[serde(deserialize_with = "number")]
    neutral_minions_killed: i64,
    #[serde(deserialize_with = "number")]
    role_bound_item: i64,
    #[serde(deserialize_with = "number")]
    largest_multi_kill: i64,
    #[serde(deserialize_with = "number")]
    damage_self_mitigated: i64,
    #[serde(deserialize_with = "number")]
    damage_dealt_to_turrets: i64,
    #[serde(deserialize_with = "flag")]
    first_blood_kill: bool,
    #[serde(deserialize_with = "flag")]
    first_blood_assist: bool,
    #[serde(deserialize_with = "number")]
    double_kills: i64,
    #[serde(deserialize_with = "number")]
    triple_kills: i64,
    #[serde(deserialize_with = "number")]
    quadra_kills: i64,
    #[serde(deserialize_with = "number")]
    penta_kills: i64,
    perks: Option<Perks>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Perks {
    styles: Option<Vec<PerkStyle>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct PerkStyle {
    #[serde(deserialize_with = "optional_number")]
    style: Option<i64>,
    selections: Option<Vec<PerkSelection>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct PerkSelection {
    #[serde(deserialize_with = "optional_number")]
    perk: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct MatchTeam {
    #[serde(deserialize_with = "number")]
    team_id: i64,
    bans: Option<Vec<Ban>>,
    objectives: Option<Objectives>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Ban {
    #[serde(deserialize_with = "number")]
    champion_id: i64,
    #[serde(deserialize_with = "number")]
    pick_turn: i64,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Objectives {
    tower: Option<Objective>,
    inhibitor: Option<Objective>,
    dragon: Option<Objective>,
    baron: Option<Objective>,
    rift_herald: Option<Objective>,
    horde: Option<Objective>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Objective {
    #[serde(deserialize_with = "optional_number")]
    kills: Option<i64>,
}

/// What `withMarks` reads of Blitz's `timeline` answer: each frame's time and
/// players. The events, most of the answer, are skipped as it is parsed.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct RiotTimeline {
    info: Option<TimelineInfo>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct TimelineInfo {
    frames: Option<Vec<Frame>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Frame {
    #[serde(deserialize_with = "number")]
    timestamp: i64,
    participant_frames: Option<HashMap<String, ParticipantFrame>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct ParticipantFrame {
    #[serde(deserialize_with = "number")]
    total_gold: i64,
    #[serde(deserialize_with = "number")]
    xp: i64,
    #[serde(deserialize_with = "number")]
    minions_killed: i64,
    #[serde(deserialize_with = "number")]
    jungle_minions_killed: i64,
}

impl RiotTimeline {
    /// The client's timeline shape, frames and players only, for `lcu::marks`.
    fn frames(&self) -> GameTimeline {
        let frames = self
            .info
            .iter()
            .flat_map(|info| info.frames.iter().flatten());
        GameTimeline {
            frames: frames
                .map(|frame| TimelineFrame {
                    timestamp: frame.timestamp,
                    participant_frames: frame
                        .participant_frames
                        .iter()
                        .flatten()
                        .map(|(id, player)| {
                            let player = LcuParticipantFrame {
                                total_gold: player.total_gold,
                                xp: player.xp,
                                minions_killed: player.minions_killed,
                                jungle_minions_killed: player.jungle_minions_killed,
                                ..Default::default()
                            };
                            (id.clone(), player)
                        })
                        .collect(),
                    ..Default::default()
                })
                .collect(),
        }
    }
}

/// `teamPosition || null`: an empty lane is none.
fn position(participant: &Participant) -> Option<String> {
    participant
        .team_position
        .clone()
        .filter(|position| !position.is_empty())
}

fn cs(participant: &Participant) -> i64 {
    participant.total_minions_killed + participant.neutral_minions_killed
}

/// `teamsOf`: each side's bans in pick order, the objectives it took.
fn teams_of(teams: &[MatchTeam]) -> Vec<GameTeam> {
    teams
        .iter()
        .map(|team| {
            let mut bans: Vec<&Ban> = team.bans.iter().flatten().collect();
            bans.sort_by_key(|ban| ban.pick_turn);
            let objectives = team.objectives.as_ref();
            let kills = |pick: fn(&Objectives) -> &Option<Objective>| {
                objectives
                    .and_then(|objectives| pick(objectives).as_ref())
                    .and_then(|objective| objective.kills)
            };
            GameTeam {
                team_id: team.team_id,
                bans: bans
                    .iter()
                    .map(|ban| ban.champion_id)
                    .filter(|id| *id > 0)
                    .collect(),
                towers: kills(|o| &o.tower).unwrap_or(0),
                inhibitors: kills(|o| &o.inhibitor).unwrap_or(0),
                dragons: kills(|o| &o.dragon).unwrap_or(0),
                barons: kills(|o| &o.baron).unwrap_or(0),
                heralds: kills(|o| &o.rift_herald).unwrap_or(0),
                grubs: kills(|o| &o.horde),
            }
        })
        .collect()
}

/// `gameOf`: one match as one of the player's games; `None` when the player
/// is not in it.
fn game_of(answer: &MatchAnswer, puuid: &str) -> Option<PlayerGame> {
    let info = answer.info.as_ref()?;
    let participants = info.participants.as_deref().unwrap_or_default();
    let me = participants
        .iter()
        .find(|p| p.puuid.as_deref() == Some(puuid))?;
    let team: Vec<&Participant> = participants
        .iter()
        .filter(|p| p.team_id == me.team_id)
        .collect();
    let styles = me
        .perks
        .as_ref()
        .and_then(|perks| perks.styles.as_deref())
        .unwrap_or_default();
    let (primary, secondary) = (styles.first(), styles.get(1));
    let keystone = primary
        .and_then(|style| style.selections.as_deref()?.first()?.perk)
        .unwrap_or(0);
    let game_id = answer
        .metadata
        .as_ref()
        .and_then(|metadata| {
            metadata
                .match_id
                .as_deref()?
                .split('_')
                .nth(1)?
                .parse()
                .ok()
        })
        .unwrap_or(0);

    Some(PlayerGame {
        game_id,
        participant_id: me.participant_id,
        played_at: info.game_creation,
        duration_seconds: info.game_duration,
        queue_id: info.queue_id,
        map_id: info.map_id.unwrap_or(SUMMONERS_RIFT),
        champion_id: me.champion_id,
        champion_level: me.champ_level,
        team_id: me.team_id,
        position: position(me),
        win: me.win,
        remake: info.game_duration < REMAKE_SECONDS,
        kills: me.kills,
        deaths: me.deaths,
        assists: me.assists,
        cs: cs(me),
        gold: me.gold_earned,
        damage_to_champions: me.total_damage_dealt_to_champions,
        vision_score: me.vision_score,
        largest_multi_kill: me.largest_multi_kill,
        multi_kills: MultiKills {
            double: me.double_kills,
            triple: me.triple_kills,
            quadra: me.quadra_kills,
            penta: me.penta_kills,
        },
        first_blood: me.first_blood_kill || me.first_blood_assist,
        items: vec![me.item0, me.item1, me.item2, me.item3, me.item4, me.item5],
        trinket: me.item6,
        role_bound_item: me.role_bound_item,
        spells: [me.summoner1_id, me.summoner2_id],
        keystone,
        primary_style: primary.and_then(|style| style.style).unwrap_or(0),
        sub_style: secondary.and_then(|style| style.style).unwrap_or(0),
        team_kills: Some(team.iter().map(|p| p.kills).sum()),
        team_damage_to_champions: Some(
            team.iter().map(|p| p.total_damage_dealt_to_champions).sum(),
        ),
        participants: participants
            .iter()
            .map(|p| GameParticipant {
                participant_id: p.participant_id,
                champion_id: p.champion_id,
                team_id: p.team_id,
                position: position(p),
                game_name: p.riot_id_game_name.clone(),
                tag_line: p.riot_id_tagline.clone(),
                win: p.win,
                kills: p.kills,
                deaths: p.deaths,
                assists: p.assists,
                cs: cs(p),
                gold_earned: p.gold_earned,
                damage_to_champions: p.total_damage_dealt_to_champions,
                vision_score: p.vision_score,
                damage_self_mitigated: p.damage_self_mitigated,
                damage_to_turrets: p.damage_dealt_to_turrets,
                marks: Vec::new(),
            })
            .collect(),
        teams: teams_of(info.teams.as_deref().unwrap_or_default()),
    })
}

/// `withMarks`: every participant's marks from the game's timeline.
fn with_marks(mut game: PlayerGame, timeline: Option<&RiotTimeline>) -> PlayerGame {
    let Some(timeline) = timeline else {
        return game;
    };
    let mut marks = marks_by_participant(&timeline.frames());
    for participant in &mut game.participants {
        if let Some(read) = marks.remove(&participant.participant_id) {
            participant.marks = read;
        }
    }
    game
}

/// `gameIdOfMatch`: the game a match id names (`EUW1_7123456789`), when it names one.
fn game_id_of_match(id: &str) -> Option<i64> {
    let tail = id.rsplit('_').next()?;
    tail.parse::<i64>().ok().filter(|id| *id > 0)
}

/// Whether the game is read with its timeline: the lane leads are a Summoner's
/// Rift reading, and a remake has none worth reading.
fn wants_marks(game: &PlayerGame) -> bool {
    game.map_id == SUMMONERS_RIFT && !game.remake
}

/// `readHistoryGame` without its reads: the game the match makes for `puuid`,
/// under the id it was asked by, with the timeline's marks where it wants them.
fn history_game(
    id: &str,
    puuid: &str,
    answer: &MatchAnswer,
    timeline: Option<&RiotTimeline>,
) -> Option<PlayerGame> {
    let mut game = game_of(answer, puuid)?;
    game.game_id = game_id_of_match(id).unwrap_or(game.game_id);
    Some(if wants_marks(&game) {
        with_marks(game, timeline)
    } else {
        game
    })
}

/// One match read, sent to the webview as it lands: `game` is `None` when the
/// match could not be read or the player is not in it.
#[derive(Debug, Clone, Serialize)]
pub struct HistoryGameRead {
    pub id: String,
    pub game: Option<PlayerGame>,
}

/// A Riot match id: a platform and a game number (`EUW1_7123456789`).
fn match_id(id: &str) -> bool {
    id.split_once('_').is_some_and(|(platform, game)| {
        !platform.is_empty()
            && platform.bytes().all(|b| b.is_ascii_alphanumeric())
            && !game.is_empty()
            && game.bytes().all(|b| b.is_ascii_digit())
    })
}

fn kept(key: &str) -> Option<PlayerGame> {
    GAMES
        .lock_or_recover()
        .get(key)
        .map(|(_, game)| game.clone())
}

fn keep(key: String, game: PlayerGame) {
    let mut games = GAMES.lock_or_recover();
    games.insert(key, (Instant::now(), game));
    while games.len() > KEPT {
        let Some(oldest) = games
            .iter()
            .min_by_key(|(_, (at, _))| *at)
            .map(|(key, _)| key.clone())
        else {
            break;
        };
        games.remove(&oldest);
    }
}

/// One match, read and reduced: the match first, its timeline only for a game
/// that wants its marks — a timeline that fails leaves the game without them.
async fn read_game<F, Fut>(id: String, puuid: Arc<str>, fetch: F) -> HistoryGameRead
where
    F: Fn(String) -> Fut,
    Fut: std::future::Future<Output = Result<Vec<u8>, String>>,
{
    let key = format!("{id} {puuid}");
    if let Some(game) = kept(&key) {
        return HistoryGameRead {
            id,
            game: Some(game),
        };
    }
    let answer = fetch(format!("lol/match/{id}"))
        .await
        .and_then(|bytes| serde_json::from_slice::<MatchAnswer>(&bytes).map_err(|e| e.to_string()))
        .inspect_err(|error| tracing::debug!(%error, id, "no Blitz match"));
    let Ok(answer) = answer else {
        return HistoryGameRead { id, game: None };
    };
    let Some(game) = history_game(&id, &puuid, &answer, None) else {
        return HistoryGameRead { id, game: None };
    };
    let game = if wants_marks(&game) {
        let timeline = fetch(format!("lol/timeline/{id}"))
            .await
            .and_then(|bytes| {
                serde_json::from_slice::<RiotTimeline>(&bytes).map_err(|e| e.to_string())
            })
            .inspect_err(|error| tracing::debug!(%error, id, "no Blitz timeline"))
            .ok();
        with_marks(game, timeline.as_ref())
    } else {
        game
    };
    keep(key, game.clone());
    HistoryGameRead {
        id,
        game: Some(game),
    }
}

/// Every match of `ids`, `GAMES_AT_ONCE` at a time, each handed to `send` as
/// it lands — exactly one read per id, a failure included.
async fn read_games<F, Fut>(
    puuid: &str,
    ids: Vec<String>,
    fetch: F,
    mut send: impl FnMut(HistoryGameRead) -> Result<(), String>,
) -> Result<(), String>
where
    F: Fn(String) -> Fut + Clone + Send + 'static,
    Fut: std::future::Future<Output = Result<Vec<u8>, String>> + Send + 'static,
{
    let puuid: Arc<str> = Arc::from(puuid);
    let mut reads = JoinSet::new();
    for id in ids {
        if reads.len() >= GAMES_AT_ONCE {
            if let Some(Ok(read)) = reads.join_next().await {
                send(read)?;
            }
        }
        reads.spawn(read_game(id, Arc::clone(&puuid), fetch.clone()));
    }
    while let Some(read) = reads.join_next().await {
        if let Ok(read) = read {
            send(read)?;
        }
    }
    Ok(())
}

/// The player's games of `match_ids` (`useDeepHistory`'s step), each sent on
/// `on_game` as it is read and reduced. Resolves once every id has had its
/// read sent.
#[tauri::command]
pub async fn blitz_history_games(
    puuid: String,
    match_ids: Vec<String>,
    on_game: Channel<HistoryGameRead>,
) -> Result<(), String> {
    if match_ids.len() > MAX_IDS {
        return Err(format!(
            "{} matches at once, {MAX_IDS} at most",
            match_ids.len()
        ));
    }
    if let Some(id) = match_ids.iter().find(|id| !match_id(id)) {
        return Err(format!("{id} is not a match id"));
    }
    read_games(&puuid, match_ids, crate::sources::fetch_bytes_lol, |read| {
        on_game.send(read).map_err(|error| error.to_string())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What `desktop/fixtures/blitz-history` holds: the matches and timelines,
    /// and what the JS reducer made of them (`tests/blitz-history-parity.test.ts`
    /// checks the JS side against the same file).
    #[derive(Deserialize)]
    struct Case {
        id: String,
        puuid: String,
        #[serde(rename = "match")]
        answer: serde_json::Value,
        timeline: Option<serde_json::Value>,
    }

    #[test]
    fn reduces_each_match_as_the_webview_does() {
        let cases: Vec<Case> =
            serde_json::from_str(include_str!("../../fixtures/blitz-history/cases.json")).unwrap();
        let expected: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../../fixtures/blitz-history/expected.json"))
                .unwrap();
        assert_eq!(cases.len(), expected.len());
        for (case, expected) in cases.iter().zip(&expected) {
            let answer: MatchAnswer = serde_json::from_value(case.answer.clone()).unwrap();
            let timeline: Option<RiotTimeline> = case
                .timeline
                .clone()
                .map(|timeline| serde_json::from_value(timeline).unwrap());
            let game = history_game(&case.id, &case.puuid, &answer, timeline.as_ref());
            let made = serde_json::to_value(&game).unwrap();
            if let Some(path) = first_difference(&made, expected, String::new()) {
                panic!("{}: {path} differs", case.id);
            }
        }
    }

    /// Where two values first part, to say what a failing case got wrong.
    fn first_difference(
        made: &serde_json::Value,
        expected: &serde_json::Value,
        path: String,
    ) -> Option<String> {
        use serde_json::Value;
        match (made, expected) {
            (Value::Object(made), Value::Object(expected)) => {
                let keys: std::collections::BTreeSet<_> =
                    made.keys().chain(expected.keys()).collect();
                keys.into_iter()
                    .find_map(|key| match (made.get(key), expected.get(key)) {
                        (Some(a), Some(b)) => first_difference(a, b, format!("{path}.{key}")),
                        (a, b) => Some(format!("{path}.{key} ({a:?} / {b:?})")),
                    })
            }
            (Value::Array(made), Value::Array(expected)) if made.len() == expected.len() => made
                .iter()
                .zip(expected)
                .enumerate()
                .find_map(|(index, (a, b))| first_difference(a, b, format!("{path}[{index}]"))),
            (a, b) if a == b => None,
            (a, b) => Some(format!("{path} ({a} / {b})")),
        }
    }

    #[test]
    fn only_match_ids_are_read() {
        assert!(match_id("EUW1_7123456789"));
        assert!(match_id("KR_1"));
        assert!(!match_id("EUW1_"));
        assert!(!match_id("_1"));
        assert!(!match_id("EUW1_12a"));
        assert!(!match_id("EUW1_1/../x"));
        assert!(!match_id("EUW1"));
        assert_eq!(game_id_of_match("EUW1_7123456789"), Some(7_123_456_789));
        assert_eq!(game_id_of_match("EUW1_0"), None);
    }

    fn answer(id: u64, puuid: &str, duration: i64) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({
            "metadata": { "matchId": format!("EUW1_{id}") },
            "info": { "gameCreation": id, "gameDuration": duration, "queueId": 420, "mapId": 11,
              "participants": [{ "puuid": puuid, "participantId": 1, "teamId": 100, "kills": 3 }] },
        }))
        .unwrap()
    }

    #[tokio::test]
    async fn every_id_gets_one_read_and_a_game_is_read_once() {
        use std::sync::atomic::{AtomicU32, Ordering};
        static FETCHED: AtomicU32 = AtomicU32::new(0);
        let fetch = |path: String| async move {
            FETCHED.fetch_add(1, Ordering::SeqCst);
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
            if path.contains("EUW1_3") {
                return Err("offline".to_string());
            }
            if path.starts_with("lol/timeline/") {
                return Ok(br#"{ "info": { "frames": [ { "timestamp": 300000, "participantFrames": { "1": { "totalGold": 1800 } } } ] } }"#.to_vec());
            }
            let id: u64 = path.rsplit('_').next().unwrap().parse().unwrap();
            Ok(answer(
                id,
                "history-test-me",
                if id == 5 { 200 } else { 1800 },
            ))
        };
        let ids: Vec<String> = (1..=6).map(|id| format!("EUW1_{id}")).collect();
        let mut reads = Vec::new();
        read_games("history-test-me", ids.clone(), fetch, |read| {
            reads.push(read);
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(reads.len(), 6);
        let game = |id: &str| {
            reads
                .iter()
                .find(|read| read.id == id)
                .unwrap()
                .game
                .clone()
        };
        assert!(game("EUW1_3").is_none());
        let first = game("EUW1_1").unwrap();
        assert_eq!(first.game_id, 1);
        assert_eq!(first.participants[0].marks[0].gold, 1800);
        // A remake is not read with its timeline.
        assert!(game("EUW1_5").unwrap().participants[0].marks.is_empty());
        // Five matches, four timelines (not the failed one nor the remake's).
        assert_eq!(FETCHED.load(Ordering::SeqCst), 10);

        // Asked again: the kept games, only the failed one read again.
        let mut again = 0;
        read_games("history-test-me", ids, fetch, |_| {
            again += 1;
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(again, 6);
        assert_eq!(FETCHED.load(Ordering::SeqCst), 11);
    }
}
