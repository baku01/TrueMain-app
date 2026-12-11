//! Any player's champion mastery with its exact points, from championmastery.gg
//! (which reads Riot's own): Blitz keeps the levels only. The player's page is
//! a whole HTML document; the shell reads it and hands the webview the rows
//! alone, kept in the sources' cache as those rows rather than as the page.
//!
//! The reading is `parseMasteryPage` in `app/utils/sources/championmastery.ts`,
//! the same pattern: the browser-only `npm run dev` still reads through it, and
//! `fixtures/championmastery` holds what both make of the same page.

use std::sync::{Arc, LazyLock};

use regex::Regex;
use serde::Serialize;
use serde_json::value::RawValue;

/// One champion's row: its id, level, points and when it was last played
/// (epoch ms, `None` where the page says 0) — `ChampionMastery` in `types/lcu.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MasteryRow {
    pub champion_id: i64,
    pub champion_level: i64,
    pub champion_points: i64,
    pub last_play_time: Option<i64>,
}

/// A row of the page's table: its link names the champion's id, then its
/// level, its points (`data-value`) and when it was last played
/// (`data-format-time`). ASCII digits only, as JS reads `\d`.
static ROW: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r#"<tr><td><a[^>]*champion=([0-9]+)[^>]*>[^<]*</a></td><td>([0-9]+)</td><td[^>]*data-value="([0-9]+)"[^>]*>[\s\S]*?data-format-time="([0-9]+)""#,
    )
    .expect("the mastery row pattern")
});

fn number(text: &str) -> i64 {
    text.parse().unwrap_or(0)
}

/// Every row of the page, most points first, as the page lists them.
pub fn parse_mastery_page(html: &str) -> Vec<MasteryRow> {
    let mut rows: Vec<MasteryRow> = ROW
        .captures_iter(html)
        .map(|row| MasteryRow {
            champion_id: number(&row[1]),
            champion_level: number(&row[2]),
            champion_points: number(&row[3]),
            last_play_time: Some(number(&row[4])).filter(|at| *at != 0),
        })
        .collect();
    rows.sort_by_key(|row| std::cmp::Reverse(row.champion_points));
    rows
}

/// A player's mastery by Riot ID (`Name#TAG`) on championmastery.gg's
/// `region` (`EUW`); empty when the page lists none.
#[tauri::command]
pub async fn championmastery_points(
    riot_id: String,
    region: String,
) -> Result<Box<RawValue>, String> {
    let query = vec![
        ("riotId".to_string(), riot_id),
        ("region".to_string(), region),
        ("lang".to_string(), "en_US".to_string()),
    ];
    let raw = crate::sources::read_page("championmastery", "player", query, |html| {
        serde_json::value::to_raw_value(&parse_mastery_page(&html))
            .map(Arc::from)
            .map_err(|error| error.to_string())
    })
    .await?;
    Ok(raw.as_ref().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `fixtures/championmastery`: a page and what the JS reading made of it
    /// (`tests/championmastery.test.ts` checks the JS side against the same file).
    #[test]
    fn reads_the_page_as_the_webview_does() {
        let rows = parse_mastery_page(include_str!("../../fixtures/championmastery/page.html"));
        let expected: serde_json::Value =
            serde_json::from_str(include_str!("../../fixtures/championmastery/expected.json"))
                .unwrap();
        assert_eq!(serde_json::to_value(&rows).unwrap(), expected);
    }

    #[test]
    fn reads_nothing_from_a_page_without_the_table() {
        assert!(parse_mastery_page("<html>Summoner not found</html>").is_empty());
    }
}
