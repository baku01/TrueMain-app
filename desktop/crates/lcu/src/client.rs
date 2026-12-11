//! REST access to the running client.

use serde::de::DeserializeOwned;

use crate::champ_select::SpellSelection;
use crate::credentials::Credentials;
use crate::detail::GameTimeline;
use crate::error::{Error, Result};
use crate::item_sets::{
    decode_item_sets, is_ours, plan_item_set_import, players_set_uids, without_ours, ItemSetDraft,
};
use crate::lobby::Lobby;
use crate::model::{
    ChampSelectSession, ChampionMastery, CurrentSummoner, GameflowPhase, GameflowSession,
    ReadyCheck,
};
use crate::record::{HistoryGame, MatchHistory, RankedStats, SummonerProfile};
use crate::runes::{extra_owned_pages, plan_import, RuneImportPlan, RunePage, RunePageDraft};
use crate::tls;

/// An authenticated connection to one running client.
///
/// Tied to the port and token it was built with, so it dies with the client
/// that issued them — which is why reconnection rebuilds it rather than
/// refreshing it.
pub struct LcuClient {
    http: reqwest::Client,
    credentials: Credentials,
}

impl LcuClient {
    pub fn new(credentials: Credentials) -> Result<Self> {
        let http = reqwest::Client::builder()
            .use_preconfigured_tls(tls::client_config()?)
            // The client is on loopback; a request that takes this long means it
            // is wedged, and the app should say "not running" rather than hang.
            .timeout(std::time::Duration::from_secs(5))
            .build()?;

        Ok(Self { http, credentials })
    }

    /// Discover a running client and connect to it.
    pub async fn connect() -> Result<Self> {
        Self::new(crate::credentials::discover().await?)
    }

    pub fn credentials(&self) -> &Credentials {
        &self.credentials
    }

    async fn get_raw(&self, path: &str) -> Result<String> {
        let response = self
            .http
            .get(format!("{}{path}", self.credentials.base_url()))
            .header(
                reqwest::header::AUTHORIZATION,
                self.credentials.authorization_header(),
            )
            .send()
            .await?;

        let status = response.status();
        if status == reqwest::StatusCode::UNAUTHORIZED {
            return Err(Error::Unauthorized);
        }
        if !status.is_success() {
            return Err(Error::UnexpectedStatus {
                status: status.as_u16(),
                path: path.to_string(),
            });
        }

        Ok(response.text().await?)
    }

    async fn get_json<T: DeserializeOwned>(&self, path: &str) -> Result<T> {
        let body = self.get_raw(path).await?;
        serde_json::from_str(&body).map_err(|e| Error::Decode(e.to_string()))
    }

    /// Any request, answered as the client answered it: its status and its
    /// JSON body (`Null` when empty, a string when not JSON). For the phone
    /// link, which relays what a paired phone asks after checking it against
    /// its allow-list; everything the app itself does goes through the typed
    /// methods.
    pub async fn request(
        &self,
        method: &str,
        path: &str,
        body: Option<&serde_json::Value>,
    ) -> Result<(u16, serde_json::Value)> {
        let method = reqwest::Method::from_bytes(method.as_bytes())
            .map_err(|_| Error::Transport(format!("not an HTTP method: {method}")))?;
        let mut request = self
            .http
            .request(method, format!("{}{path}", self.credentials.base_url()))
            .header(
                reqwest::header::AUTHORIZATION,
                self.credentials.authorization_header(),
            );
        if let Some(body) = body {
            request = request.json(body);
        }
        let response = request.send().await?;
        let status = response.status().as_u16();
        let text = response.text().await?;
        let body = if text.trim().is_empty() {
            serde_json::Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(serde_json::Value::String(text))
        };
        Ok((status, body))
    }

    /// The client's install directory (`C:/Riot Games/League of Legends`,
    /// `/Applications/League of Legends.app/Contents/LoL`): the game reads its
    /// recommended item sets from the `Config` folder under it.
    pub async fn install_dir(&self) -> Result<String> {
        self.get_json("/data-store/v1/install-dir").await
    }

    /// Where the player is. Answers a bare JSON string, not an object.
    pub async fn gameflow_phase(&self) -> Result<GameflowPhase> {
        let body = self.get_raw("/lol-gameflow/v1/gameflow-phase").await?;
        Ok(GameflowPhase::from_client_value(&body))
    }

    /// The game the gameflow is about: its id and queue. `None` outside a
    /// game flow, which the client answers with a 404.
    pub async fn gameflow_session(&self) -> Result<Option<GameflowSession>> {
        match self.get_json("/lol-gameflow/v1/session").await {
            Ok(session) => Ok(Some(session)),
            Err(Error::UnexpectedStatus { status: 404, .. }) => Ok(None),
            Err(other) => Err(other),
        }
    }

    /// The match found, while the players answer it. `None` outside a
    /// ready check, which the client answers with a 404.
    pub async fn ready_check(&self) -> Result<Option<ReadyCheck>> {
        match self.get_json("/lol-matchmaking/v1/ready-check").await {
            Ok(check) => Ok(Some(check)),
            Err(Error::UnexpectedStatus { status: 404, .. }) => Ok(None),
            Err(other) => Err(other),
        }
    }

    /// Accept the match found, as the client's own button does. Only on the
    /// player's standing choice (`auto accept` in the settings), only while
    /// `ReadyCheck::awaits_answer`.
    pub async fn accept_ready_check(&self) -> Result<()> {
        self.send::<()>(
            reqwest::Method::POST,
            "/lol-matchmaking/v1/ready-check/accept",
            None,
        )
        .await?;
        Ok(())
    }

    /// The current draft.
    ///
    /// Outside champ select the client answers 404, which is an answer and not
    /// a failure — hence `Option` rather than an error the caller has to
    /// pattern-match on a status code to interpret.
    pub async fn champ_select_session(&self) -> Result<Option<ChampSelectSession>> {
        match self.get_json("/lol-champ-select/v1/session").await {
            Ok(session) => Ok(Some(session)),
            Err(Error::UnexpectedStatus { status: 404, .. }) => Ok(None),
            Err(other) => Err(other),
        }
    }

    /// The player's game keybindings as the client keeps them: sections of
    /// `evtName → "[Ctrl][q],[F5]"`, parsed by `shell_state::keys`.
    pub async fn input_settings(&self) -> Result<String> {
        self.get_raw("/lol-game-settings/v1/input-settings").await
    }

    /// The player's game settings as the client keeps them: sections of
    /// typed values (`HUD.GlobalScale`, `HUD.MirroredScoreboard`…), parsed
    /// by `shell_state::scoreboard`.
    pub async fn game_settings(&self) -> Result<String> {
        self.get_raw("/lol-game-settings/v1/game-settings").await
    }

    /// Who is logged in. This is how the app knows whose dashboard to open,
    /// with no input from the player.
    pub async fn current_summoner(&self) -> Result<CurrentSummoner> {
        self.get_json("/lol-summoner/v1/current-summoner").await
    }

    /// The logged-in player's mastery on every champion they have played, in
    /// no particular order. What the draft ranks the player's own pool from.
    pub async fn champion_mastery(&self) -> Result<Vec<ChampionMastery>> {
        self.get_json("/lol-champion-mastery/v1/local-player/champion-mastery")
            .await
    }
}

/// The player's own record, for the dashboard (`record`). Read on demand, not
/// followed: none of it changes while the player sits in the client, only when
/// a game ends.
impl LcuClient {
    pub async fn ranked_stats(&self) -> Result<RankedStats> {
        self.get_json("/lol-ranked/v1/current-ranked-stats").await
    }

    pub async fn summoner_profile(&self) -> Result<SummonerProfile> {
        self.get_json("/lol-summoner/v1/current-summoner/summoner-profile")
            .await
    }

    /// `count` of the player's games, newest first, skipping the latest
    /// `begin`. The client pages its history with an inclusive end index.
    pub async fn match_history(&self, begin: usize, count: usize) -> Result<MatchHistory> {
        let end = (begin + count).saturating_sub(1);
        self.get_json(&format!(
            "/lol-match-history/v1/products/lol/current-summoner/matches?begIndex={begin}&endIndex={end}"
        ))
        .await
    }

    /// `count` of another player's games, newest first — read by the client
    /// under the player's own session, never on TrueMain's Riot key (#1753).
    pub async fn match_history_of(&self, puuid: &str, count: usize) -> Result<MatchHistory> {
        self.match_history_page_of(puuid, 0, count).await
    }

    /// `count` of another player's games, skipping their latest `begin` — how
    /// the Game page looks further back for their games on a champion (#1863).
    pub async fn match_history_page_of(
        &self,
        puuid: &str,
        begin: usize,
        count: usize,
    ) -> Result<MatchHistory> {
        let end = (begin + count).saturating_sub(1);
        self.get_json(&format!(
            "/lol-match-history/v1/products/lol/{puuid}/matches?begIndex={begin}&endIndex={end}"
        ))
        .await
    }

    /// Any player's Riot ID, by puuid: the gameflow session lists the game's
    /// players without their names.
    pub async fn summoner_by_puuid(&self, puuid: &str) -> Result<CurrentSummoner> {
        self.get_json(&format!("/lol-summoner/v2/summoners/puuid/{puuid}"))
            .await
    }

    /// Another player's ranked standing, read by the client like their
    /// history (#1828).
    pub async fn ranked_stats_of(&self, puuid: &str) -> Result<RankedStats> {
        self.get_json(&format!("/lol-ranked/v1/ranked-stats/{puuid}"))
            .await
    }

    /// One game's full scoreboard — all ten participants, which the history
    /// list leaves out.
    pub async fn game(&self, game_id: i64) -> Result<HistoryGame> {
        self.get_json(&format!("/lol-match-history/v1/games/{game_id}"))
            .await
    }

    /// One game's timeline — a frame a minute, with its item and skill events.
    pub async fn game_timeline(&self, game_id: i64) -> Result<GameTimeline> {
        self.get_json(&format!("/lol-match-history/v1/game-timelines/{game_id}"))
            .await
    }
}

/// The write path: pushing a rune page or an item set into the client.
impl LcuClient {
    /// How many pages the client lets a player keep. Read from the client,
    /// since Riot has raised this before and a hard-coded ceiling would start
    /// refusing imports on a list that still has room — or, worse, free a
    /// player's page on one. `None` when the client does not say.
    async fn owned_page_limit(&self) -> Result<Option<usize>> {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Inventory {
            owned_page_count: Option<usize>,
        }

        Ok(self
            .get_json::<Inventory>("/lol-perks/v1/inventory")
            .await?
            .owned_page_count)
    }

    pub async fn rune_pages(&self) -> Result<Vec<RunePage>> {
        self.get_json("/lol-perks/v1/pages").await
    }

    /// Push a rune page and select it.
    ///
    /// Call this from an explicit user action only. Like the item set and the
    /// champion select writes, the distance between doing it on a click and
    /// doing it on a pick is the distance between a tool and a policy
    /// violation.
    ///
    /// Rewrites the page this app owns when one exists, so a player does not
    /// end a session with one TrueMain page per game. When the list is full and
    /// none of it is ours, the player's least used page makes room, as Blitz
    /// does (`plan_import`); [`Error::NoRunePageSlot`] only when no page can
    /// go. Any other page of ours, a copy left by an earlier import, is
    /// deleted once the new one lands.
    pub async fn import_rune_page(&self, draft: &RunePageDraft) -> Result<i64> {
        let pages = self.rune_pages().await?;
        // The limit only matters when no page of ours can be rewritten, so
        // the inventory is read only then; unread, the page is created first
        // and a page freed only if the client refuses it (`CreateElseReplace`).
        let mut plan = plan_import(&pages, None);
        if matches!(plan, RuneImportPlan::CreateElseReplace { .. }) {
            let limit = self.owned_page_limit().await.unwrap_or_else(|error| {
                tracing::warn!(%error, "the rune page limit could not be read");
                None
            });
            plan = plan_import(&pages, limit);
        }

        let page_id = match plan {
            RuneImportPlan::NoSlotAvailable => return Err(Error::NoRunePageSlot),
            RuneImportPlan::CreateElseReplace { page_id } => {
                match (self.create_rune_page(draft).await, page_id) {
                    // Refused with a page to free: the list was full after all.
                    (Err(Error::UnexpectedStatus { status, .. }), Some(page_id))
                        if (400..500).contains(&status) =>
                    {
                        tracing::info!(
                            status,
                            "the client refused a new rune page: freeing the least used one"
                        );
                        let freed = pages.iter().find(|page| page.id == page_id);
                        self.replace_players_rune_page(page_id, freed, draft)
                            .await?
                    }
                    (created, _) => created?,
                }
            }
            RuneImportPlan::Create => self.create_rune_page(draft).await?,
            RuneImportPlan::ReplaceOwn { page_id } => {
                self.rewrite_own_rune_page(page_id, draft).await?
            }
            RuneImportPlan::ReplaceLeastUsed { page_id } => {
                let freed = pages.iter().find(|page| page.id == page_id);
                self.replace_players_rune_page(page_id, freed, draft)
                    .await?
            }
        };
        self.put_json("/lol-perks/v1/currentpage", &page_id).await?;
        // One TrueMain page is enough: copies from earlier imports go, and a
        // failure to delete one never fails the import that just landed.
        for extra in extra_owned_pages(&pages, page_id) {
            if let Err(error) = self.delete(&format!("/lol-perks/v1/pages/{extra}")).await {
                tracing::warn!(%error, page = extra, "a leftover TrueMain rune page could not be deleted");
            }
        }
        Ok(page_id)
    }

    async fn create_rune_page(&self, draft: &RunePageDraft) -> Result<i64> {
        let created: RunePage = self.post_json("/lol-perks/v1/pages", draft).await?;
        Ok(created.id)
    }

    /// Our page, rewritten in place. Should the client refuse the rewrite, the
    /// page is ours to delete and create again, as imports did before.
    async fn rewrite_own_rune_page(&self, page_id: i64, draft: &RunePageDraft) -> Result<i64> {
        let path = format!("/lol-perks/v1/pages/{page_id}");
        let mut body = serde_json::to_value(draft).map_err(|e| Error::Decode(e.to_string()))?;
        body["id"] = page_id.into();
        match self.put_json(&path, &body).await {
            Ok(()) => Ok(page_id),
            Err(Error::UnexpectedStatus { status, .. }) if (400..500).contains(&status) => {
                tracing::warn!(status, "the client refused our rune page's rewrite");
                self.delete(&path).await?;
                self.create_rune_page(draft).await
            }
            Err(other) => Err(other),
        }
    }

    /// A page of the player's, deleted to make room: the list is full, so the
    /// new page cannot be created first. Should it then fail to land, the
    /// freed page is created again from what was read of it, so a refused
    /// import does not cost the player a page.
    async fn replace_players_rune_page(
        &self,
        page_id: i64,
        freed: Option<&RunePage>,
        draft: &RunePageDraft,
    ) -> Result<i64> {
        self.delete(&format!("/lol-perks/v1/pages/{page_id}"))
            .await?;
        match self.create_rune_page(draft).await {
            Ok(created) => Ok(created),
            Err(error) => {
                if let Some(freed) = freed {
                    if let Err(restore) = self.create_rune_page(&freed.to_draft()).await {
                        tracing::error!(%error, %restore, page = %freed.name, "a rune page freed for an import could not be put back");
                    }
                }
                Err(error)
            }
        }
    }
}

/// The write path, continued: the item set (#1908).
impl LcuClient {
    /// The account's item-set document and its list of sets, read raw. Any
    /// failure — the request or the decoding — is
    /// [`Error::ItemSetsUnreadable`], so no caller can mistake it for an empty
    /// list and write that back.
    pub async fn item_sets(
        &self,
        summoner_id: i64,
    ) -> Result<(serde_json::Value, Vec<serde_json::Value>)> {
        self.get_raw(&item_sets_path(summoner_id))
            .await
            .and_then(|body| decode_item_sets(&body))
            .map_err(|error| Error::ItemSetsUnreadable(error.to_string()))
    }

    /// Write `draft` as the one item set this app owns.
    ///
    /// Call this from an explicit user action only, like
    /// [`Self::import_rune_page`]: an import on click is a tool, an import on a
    /// pick is an automation acting on the player's behalf.
    ///
    /// The client only takes the account's whole list, so this reads it right
    /// before writing, rewrites our set in place (`plan_item_set_import`), and
    /// reads it again after: a list whose player sets no longer match is
    /// [`Error::PlayerItemSetsChanged`]. A list that could not be read is
    /// [`Error::ItemSetsUnreadable`], and nothing is written.
    pub async fn import_item_set(&self, draft: &ItemSetDraft) -> Result<()> {
        let summoner_id = self.item_sets_owner().await?;
        let (mut document, existing) = self.item_sets(summoner_id).await?;

        let planned = plan_item_set_import(&existing, draft, &uuid::Uuid::new_v4().to_string());
        let expected = players_set_uids(&existing);
        document["itemSets"] = serde_json::Value::Array(planned);
        self.put_json(&item_sets_path(summoner_id), &document)
            .await?;

        match self.item_sets(summoner_id).await {
            Ok((_, written)) if players_set_uids(&written) != expected => {
                tracing::warn!(
                    before = expected.len(),
                    after = players_set_uids(&written).len(),
                    "the player's item sets changed across an import"
                );
                Err(Error::PlayerItemSetsChanged)
            }
            Ok(_) => Ok(()),
            // The write went through; a re-read that fails proves nothing
            // either way, so it is logged rather than reported as a loss.
            Err(error) => {
                tracing::warn!(%error, "could not re-read the item sets after an import");
                Ok(())
            }
        }
    }
}

/// The item set's end (#1908): taken out when a game ends, as Blitz does, so
/// the shop lists no TrueMain set between games.
impl LcuClient {
    /// The summoner whose item sets are read and written. Narrow on purpose:
    /// read at the write, and kept out of `CurrentSummoner`, whose readings
    /// tapes record.
    async fn item_sets_owner(&self) -> Result<i64> {
        #[derive(serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Summoner {
            summoner_id: i64,
        }
        Ok(self
            .get_json::<Summoner>("/lol-summoner/v1/current-summoner")
            .await
            .map_err(|error| Error::ItemSetsUnreadable(error.to_string()))?
            .summoner_id)
    }

    /// Take this app's item sets out of the account's list, every set of the
    /// player's written back as read (`without_ours`). False when there was
    /// none to take out, and nothing was written; a list that could not be
    /// read is [`Error::ItemSetsUnreadable`], and nothing is written either.
    pub async fn remove_item_sets(&self) -> Result<bool> {
        let summoner_id = self.item_sets_owner().await?;
        let (mut document, existing) = self.item_sets(summoner_id).await?;
        if !existing.iter().any(is_ours) {
            return Ok(false);
        }
        document["itemSets"] = serde_json::Value::Array(without_ours(&existing));
        self.put_json(&item_sets_path(summoner_id), &document)
            .await?;
        Ok(true)
    }
}

/// The write path into champion select (#1909): hover, lock, ban — each on the
/// player's click only, like the rune import above.
impl LcuClient {
    /// Champions the client lets the player pick right now: owned or free,
    /// enabled, not taken. Read before writing, so the client's rule is the
    /// app's rule.
    pub async fn pickable_champions(&self) -> Result<Vec<i64>> {
        self.get_json("/lol-champ-select/v1/pickable-champion-ids")
            .await
    }

    /// Champions the client lets the player ban right now.
    pub async fn bannable_champions(&self) -> Result<Vec<i64>> {
        self.get_json("/lol-champ-select/v1/bannable-champion-ids")
            .await
    }

    /// Set the champion on one of the player's actions without completing it:
    /// a hovered pick (what the allies see as the intent) or a hovered ban.
    ///
    /// Call this from an explicit user action only — never on a timer, a phase
    /// change or a suggestion's rank. The app supports the player's decision;
    /// it never makes it.
    pub async fn hover_champion(&self, action_id: i64, champion_id: i64) -> Result<()> {
        self.send(
            reqwest::Method::PATCH,
            &format!("/lol-champ-select/v1/session/actions/{action_id}"),
            Some(&serde_json::json!({ "championId": champion_id })),
        )
        .await?;
        Ok(())
    }

    /// Lock in (or ban) the champion the action already carries. Completing
    /// rather than patching `completed: true` with a champion means a lock only
    /// ever commits what the client shows hovered.
    ///
    /// Call this from an explicit user action only, like `hover_champion`.
    pub async fn complete_action(&self, action_id: i64) -> Result<()> {
        self.send::<()>(
            reqwest::Method::POST,
            &format!("/lol-champ-select/v1/session/actions/{action_id}/complete"),
            None,
        )
        .await?;
        Ok(())
    }
}

/// The lobby of a queue with no champion select (Swiftplay): the player's
/// picks, read like the draft and written, like it, on a click only.
impl LcuClient {
    /// The lobby the player is in. `None` outside one, which the client
    /// answers with a 404.
    pub async fn lobby(&self) -> Result<Option<Lobby>> {
        match self.get_json(crate::uri::LOBBY).await {
            Ok(lobby) => Ok(Some(lobby)),
            Err(Error::UnexpectedStatus { status: 404, .. }) => Ok(None),
            Err(other) => Err(other),
        }
    }

    /// The player's slots as the client returned them, every field kept, for
    /// a write that changes one (`lobby::patch_player_slots`).
    pub async fn lobby_player_slots(&self) -> Result<Vec<serde_json::Value>> {
        let lobby: serde_json::Value = self.get_json(crate::uri::LOBBY).await?;
        Ok(lobby["localMember"]["playerSlots"]
            .as_array()
            .cloned()
            .unwrap_or_default())
    }

    /// Champions the player may put in a slot: owned or free this week, and
    /// not disabled. Read off champion select's grid, which the client serves
    /// in the lobby too, as Blitz reads it.
    pub async fn grid_champions(&self) -> Result<Vec<i64>> {
        #[derive(serde::Deserialize, Default)]
        #[serde(rename_all = "camelCase", default)]
        struct GridChampion {
            id: i64,
            owned: bool,
            free_to_play: bool,
            disabled: bool,
        }

        let grid: Vec<GridChampion> = self
            .get_json("/lol-champ-select/v1/all-grid-champions")
            .await?;
        Ok(grid
            .into_iter()
            .filter(|champion| !champion.disabled && (champion.owned || champion.free_to_play))
            .map(|champion| champion.id)
            .collect())
    }

    /// Write the player's slots back, whole — the only form the client takes.
    ///
    /// Call this from an explicit user action only, like the champion select
    /// writes: a pick, its spells and its runes are the player's to make.
    pub async fn set_player_slots(&self, slots: &[serde_json::Value]) -> Result<()> {
        self.put_json(
            "/lol-lobby/v1/lobby/members/localMember/player-slots",
            &slots,
        )
        .await
    }
}

/// The write path, continued: a kit's summoner spells (#2185).
impl LcuClient {
    /// Set the player's two summoner spells in champion select.
    ///
    /// Call this from an explicit user action only, like the rune and item set
    /// imports: the spells are part of champion select's own state, which the
    /// app writes on a click and never on a pick, a lock or a timer.
    pub async fn set_summoner_spells(&self, selection: &SpellSelection) -> Result<()> {
        self.send(
            reqwest::Method::PATCH,
            "/lol-champ-select/v1/session/my-selection",
            Some(selection),
        )
        .await?;
        Ok(())
    }
}

impl LcuClient {
    async fn send<B: serde::Serialize>(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<&B>,
    ) -> Result<String> {
        let mut request = self
            .http
            .request(method, format!("{}{path}", self.credentials.base_url()))
            .header(
                reqwest::header::AUTHORIZATION,
                self.credentials.authorization_header(),
            );
        if let Some(body) = body {
            request = request.json(body);
        }

        let response = request.send().await?;
        let status = response.status();
        if status == reqwest::StatusCode::UNAUTHORIZED {
            return Err(Error::Unauthorized);
        }
        if !status.is_success() {
            return Err(Error::UnexpectedStatus {
                status: status.as_u16(),
                path: path.to_string(),
            });
        }

        Ok(response.text().await?)
    }

    async fn post_json<B: serde::Serialize, T: DeserializeOwned>(
        &self,
        path: &str,
        body: &B,
    ) -> Result<T> {
        let text = self.send(reqwest::Method::POST, path, Some(body)).await?;
        serde_json::from_str(&text).map_err(|e| Error::Decode(e.to_string()))
    }

    async fn put_json<B: serde::Serialize>(&self, path: &str, body: &B) -> Result<()> {
        self.send(reqwest::Method::PUT, path, Some(body)).await?;
        Ok(())
    }

    async fn delete(&self, path: &str) -> Result<()> {
        self.send::<()>(reqwest::Method::DELETE, path, None).await?;
        Ok(())
    }
}

fn item_sets_path(summoner_id: i64) -> String {
    format!("/lol-item-sets/v1/item-sets/{summoner_id}/sets")
}
