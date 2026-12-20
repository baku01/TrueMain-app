//! Adapted from fpramunno/lol-item-recommender (Apache-2.0, LICENSE-Teacher),
//! revision 29fa3068612e329fe93e273a98cacabb0ace4c6c. metadata.json combines
//! data/{champion_features,item_costs} and processed/{champion,item}_to_idx
//! sorted by training index. Min/max values below come from feature_stats.json.
//! Unlike inference.py we simulate a neutral game from a draft, not live data.

use std::sync::LazyLock;

type Champion = (u32, [f32; 6], [f32; 13]);
type Metadata = (Vec<Champion>, Vec<(u32, f32)>);
type Encoded = (Vec<f32>, Vec<f32>, Vec<u32>);

static DATA: LazyLock<Result<Metadata, String>> = LazyLock::new(|| {
    let data: Metadata =
        serde_json::from_str(include_str!("metadata.json")).map_err(|e| e.to_string())?;
    if data.0.len() != 172 || data.1.len() != 208 {
        return Err("Teacher: incompatible feature vocabulary".into());
    }
    Ok(data)
});

const ROLES: [&str; 5] = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
const TREES: &[u32] = &[8000, 8100, 8200, 8300, 8400];
const RUNES: [&[u32]; 6] = [
    &[
        8005, 8008, 8010, 8021, 8112, 8124, 8128, 9923, 8214, 8229, 8230, 8351, 8360, 8369, 8437,
        8439, 8465,
    ],
    TREES,
    TREES,
    &[5005, 5007, 5008],
    &[5001, 5007, 5008],
    &[5001, 5011, 5013],
];

fn norm(value: f32, min: f32, max: f32) -> f32 {
    2.0 * (value - min) / (max - min) - 1.0
}

/// The buyer is first. Rune IDs in order: keystone, primary and secondary
/// trees, offense, flex and defense shards. Missing categories stay zero.
pub(super) fn encode(
    champions: &[u32],
    roles: &[String],
    items: &[u32],
    runes: &[u32],
    slot: usize,
) -> Result<Encoded, String> {
    let (catalog, outputs) = DATA.as_ref().map_err(Clone::clone)?;
    if champions.is_empty() || champions.len() > 10 || slot > 6 || items.len() > 6 {
        return Err("Teacher: invalid draft or inventory".into());
    }
    if !catalog.iter().any(|c| c.0 == champions[0]) {
        return Err("Teacher: unsupported buyer champion".into());
    }

    // Boots, then completed item slots. Approximate a tied game with a
    // typical recall budget. These are assumptions, not observed match data.
    let minutes: f32 = [9., 12., 19., 25., 31., 37., 43.][slot];
    let level = (1. + minutes * 0.55).min(18.);
    let mut players = vec![0.; 4480];
    let mut spent = 0.;
    for (i, (id, cost)) in outputs.iter().enumerate() {
        if items.contains(id) {
            players[8 + i] = 1.;
            spent += cost;
        }
    }
    for (p, row) in players.chunks_exact_mut(448).enumerate() {
        let role = roles.get(p).map(String::as_str).unwrap_or_default();
        let cs = if role == "UTILITY" { 1. } else { 7. };
        row[..8].copy_from_slice(&[
            norm(level, 1., 20.),
            norm(minutes * 0.15, 0., 43.),
            norm(minutes * 0.15, 0., 24.),
            norm(minutes * 0.25, 0., 51.),
            norm(minutes * cs, 0., 623.),
            norm(if p == 0 { spent } else { minutes * 320. }, 0., 71725.),
            norm(if p == 0 { 1250. } else { 0. }, 0., 14384.),
            if p == 0 { 1. } else { 0. },
        ]);
        if let Some(i) = ROLES.iter().position(|r| *r == role) {
            row[394 + i] = 1.;
        }
        let id = champions.get(p).copied().unwrap_or_default();
        if let Some(i) = catalog.iter().position(|c| c.0 == id) {
            row[216 + i] = 1.;
            row[388..394].copy_from_slice(&catalog[i].1);
            row[399..412].copy_from_slice(&catalog[i].2);
        }
    }
    let mut offset = 412;
    for (choices, rune) in RUNES.iter().zip(runes) {
        if let Some(i) = choices.iter().position(|id| id == rune) {
            players[offset + i] = 1.;
        }
        offset += choices.len();
    }
    let mut condition = vec![norm(minutes, 1.1, 60.96), 0.];
    condition.extend_from_slice(&players[412..448]);
    Ok((players, condition, outputs.iter().map(|x| x.0).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn buyer_and_condition_match_training_order() {
        let (players, condition, ids) = encode(
            &[1, 2],
            &["MIDDLE".into()],
            &[1001],
            &[8005, 8000, 8400, 5005, 5008, 5013],
            1,
        )
        .unwrap();
        assert_eq!(players.len(), 4480);
        assert_eq!(ids.len(), 208);
        assert_eq!(ids[0], 1001);
        assert_eq!(players[448 + 7], 0.);
        for i in [7, 8, 216, 396, 412, 429, 438, 439, 444, 447] {
            assert_eq!(players[i], 1.);
        }
        assert_eq!(&condition[2..], &players[412..448]);
        assert_eq!(condition[1], 0.);
    }
}
