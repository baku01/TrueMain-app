//! Which local System One model answers Jev's own questions well enough, and
//! fast enough: every candidate (`eval/candidates.json`, from olaya's catalog,
//! and OpenJev Verdict) asked the gold questions (`eval/gold.json` — the
//! champion scales and item facts as the app words them, over Data Dragon's
//! texts, each with the answer a player would give), on the GPU where there is
//! one, in F32 and F16.
//!
//! `JEV_EVAL_ROOT=<dir> cargo test -p jev-local --release --test eval -- --ignored --nocapture`;
//! `JEV_EVAL_MODELS=laya,decima-base` to ask only some. A model that fails to
//! load or answer is reported and skipped, never fails the run.

use std::path::{Path, PathBuf};
use std::time::Instant;

use olaya::candle_core::{DType, Device};
use olaya::{BuiltinFamilies, Engine, HubConfig, Questions, RepoManifest, SystemOneRequest};
use serde_json::{Value, json};

const BATCH: usize = 24;

fn hub(root: &Path) -> HubConfig {
    HubConfig {
        models_dir: root.join("models"),
        cache_dir: root.join("cache"),
        tmp_dir: root.join("tmp"),
        store_dir: root.join("store"),
        offline: false,
        hf_endpoint: Some("https://huggingface.co".to_owned()),
        allow_private_network: false,
        ..HubConfig::default()
    }
}

fn installed(root: &Path, manifest: &RepoManifest) -> bool {
    let dir = root.join("models").join(&manifest.name);
    manifest.files.iter().all(|file| {
        std::fs::metadata(dir.join(&file.path))
            .map(|meta| meta.is_file() && file.size.is_none_or(|size| size == meta.len()))
            .unwrap_or(false)
    })
}

/// One answer against its expected value: right or not, and how far off (levels, or probability for a noul).
fn graded(question: &Value, answer: &Value, expect: f64) -> Option<(bool, f64)> {
    match question["type"].as_str()? {
        "score" => {
            let score = answer["score"].as_f64()?;
            Some(((score.round() - expect).abs() < 0.5, (score - expect).abs()))
        }
        "noul" => {
            let yes = answer["noul"].as_f64()?;
            Some(((yes > 0.5) == (expect > 0.5), (yes - expect).abs()))
        }
        _ => None,
    }
}

#[derive(Default)]
struct Tally {
    right: usize,
    asked: usize,
    error: f64,
}

impl Tally {
    fn add(&mut self, grade: Option<(bool, f64)>) {
        self.asked += 1;
        if let Some((right, off)) = grade {
            self.right += usize::from(right);
            self.error += off;
        } else {
            self.error += 1.0;
        }
    }

    fn show(&self) -> String {
        if self.asked == 0 {
            return "—".into();
        }
        format!("{}/{} ({:.0}%)", self.right, self.asked, 100.0 * self.right as f64 / self.asked as f64)
    }
}

/// Every gold question asked of `model`, a batch at a time: the champion and item tallies, tokens, milliseconds.
fn run(engine: &Engine, model: &str, cases: &[Value]) -> Result<(Tally, Tally, u64, u128), String> {
    let mut champions = Tally::default();
    let mut items = Tally::default();
    let mut tokens = 0u64;
    let mut millis = 0u128;
    for (index, part) in cases.chunks(BATCH).enumerate() {
        let questions: serde_json::Map<String, Value> =
            part.iter().map(|case| (case["id"].as_str().unwrap().to_owned(), case["question"].clone())).collect();
        let request: SystemOneRequest =
            serde_json::from_value(json!({ "model": model, "state": {}, "questions": questions })).map_err(|error| error.to_string())?;
        let questions = Questions::from(request.questions);
        let started = Instant::now();
        let reply = engine.ask(model, &request.state, &questions).map_err(|error| error.to_string())?;
        // The first batch pays the load: left out of the time.
        if index > 0 {
            millis += started.elapsed().as_millis();
            tokens += reply.usage.input_tokens;
        }
        let reply = serde_json::to_value(&reply).map_err(|error| error.to_string())?;
        for case in part {
            let id = case["id"].as_str().unwrap();
            let grade = graded(&case["question"], &reply["answers"][id], case["expect"].as_f64().unwrap());
            if case["question"]["type"] == "score" { champions.add(grade) } else { items.add(grade) }
        }
    }
    Ok((champions, items, tokens, millis))
}

#[test]
#[ignore]
fn local_models_against_the_gold_questions() {
    let root = std::env::var("JEV_EVAL_ROOT").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir().join("jev-eval"));
    let only: Option<Vec<String>> = std::env::var("JEV_EVAL_MODELS").ok().map(|list| list.split(',').map(str::to_owned).collect());
    let gold: Value = serde_json::from_str(include_str!("eval/gold.json")).unwrap();
    let cases = gold["cases"].as_array().unwrap().clone();
    let mut manifests: Vec<RepoManifest> = serde_json::from_str(include_str!("eval/candidates.json")).unwrap();
    manifests.insert(0, jev_local::manifest());
    manifests.retain(|manifest| only.as_ref().is_none_or(|names| names.contains(&manifest.name)));

    let device = olaya::olaya_candle::device::preferred();
    let gpu = !matches!(device, Device::Cpu);
    let dtypes: &[DType] = if gpu { &[DType::F32, DType::F16] } else { &[DType::F32] };
    let mut rows = vec![
        format!("{} gold questions ({} champion scales, {} item facts), {} a batch, on the {}", cases.len(),
            cases.iter().filter(|case| case["question"]["type"] == "score").count(),
            cases.iter().filter(|case| case["question"]["type"] == "noul").count(), BATCH, if gpu { "GPU" } else { "CPU" }),
        String::new(),
        "| model | dtype | champion scales | item facts | all | mean error | tokens/s |".into(),
        "| --- | --- | --- | --- | --- | --- | --- |".into(),
    ];

    for manifest in &manifests {
        if !installed(&root, manifest) {
            let engine = Engine::builder().builtin_families(BuiltinFamilies::all()).hub(hub(&root)).manifest(manifest.clone()).build().unwrap();
            if let Err(error) = engine.hub().pull(&manifest.name, Some(manifest)) {
                rows.push(format!("| {} | — | download failed: {} | | | | |", manifest.name, error.to_string().replace('|', "/")));
                continue;
            }
            // olaya's store keeps a second copy: not worth caching.
            for spare in ["store", "cache", "tmp"] {
                let _ = std::fs::remove_dir_all(root.join(spare));
            }
        }
        for &dtype in dtypes {
            let engine = Engine::builder()
                .builtin_families(BuiltinFamilies::all())
                .hub(hub(&root))
                .manifest(manifest.clone())
                .device(device.clone())
                .dtype(dtype)
                .max_loaded(1)
                .build()
                .unwrap();
            match run(&engine, &manifest.name, &cases) {
                Ok((champions, items, tokens, millis)) => {
                    let mut all = Tally { right: champions.right + items.right, asked: champions.asked + items.asked, error: champions.error + items.error };
                    all.error /= all.asked.max(1) as f64;
                    rows.push(format!(
                        "| {} | {:?} | {} | {} | {} | {:.2} | {:.0} |",
                        manifest.name, dtype, champions.show(), items.show(), all.show(), all.error,
                        tokens as f64 * 1000.0 / millis.max(1) as f64
                    ));
                }
                Err(error) => rows.push(format!("| {} | {:?} | failed: {} | | | | |", manifest.name, dtype, error.replace('|', "/"))),
            }
            engine.unload(&manifest.name);
            println!("{}", rows.last().unwrap());
        }
    }
    let table = rows.join("\n");
    println!("\n{table}");
    if let Ok(summary) = std::env::var("GITHUB_STEP_SUMMARY") {
        let _ = std::fs::write(summary, format!("## Local Jev models\n\n{table}\n"));
    }
}
