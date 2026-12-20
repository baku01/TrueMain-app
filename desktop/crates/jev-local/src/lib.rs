//! OpenJev Verdict (github.com/Heman10x-NGU/Verdict-open-jev), run inside the
//! app instead of TypeSafe's paid Jev API.
//!
//! [`olaya`] does the work: its hub downloads the checkpoint the Verdict README
//! publishes (`heman10x/rlcd-modernbert-151m` on Hugging Face, a GLiClass
//! ModernBERT of 151M), pinned to one commit with every file checked against
//! its SHA-256 (`verdict.manifest.json`), and its engine answers System One
//! requests — Jev's own `{ model, state, questions }` in, `{ model, answers,
//! usage }` out — with candle, on the CPU, in this process.
//!
//! What differs from Verdict's Python runtime: olaya lays the labels and the
//! question out its own way (`<<LABEL>>label: meaning … <<SEP>>question state`,
//! no "insufficient evidence" label) and the probabilities are the model's raw
//! ones, without Verdict's per-option-count temperatures. The checkpoint is
//! the same; its calibration is not.

use std::path::{Path, PathBuf};

use olaya::{BuiltinFamilies, Engine, HubConfig, Questions, RepoManifest, SystemOneRequest};

/// The name the model goes by here, and its folder under `models/`.
pub const MODEL: &str = "openjev-verdict";
const MANIFEST: &str = include_str!("verdict.manifest.json");
/// The official endpoint: olaya's default is a third-party mirror.
const HF_ENDPOINT: &str = "https://huggingface.co";

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum LocalError {
    #[error("the local Jev model is not downloaded")]
    NotInstalled,
    /// The request itself is wrong: asked again, it fails again.
    #[error("local Jev refused the request: {0}")]
    Invalid(String),
    #[error("local Jev failed: {0}")]
    Runtime(String),
}

/// The pinned manifest: files, hashes, sizes, the Hugging Face commit.
pub fn manifest() -> RepoManifest {
    serde_json::from_str(MANIFEST).expect("the embedded Verdict manifest parses")
}

/// What the download weighs, every file together.
pub fn total_bytes() -> u64 {
    manifest().files.iter().filter_map(|file| file.size).sum()
}

fn hub_config(root: &Path) -> HubConfig {
    HubConfig {
        models_dir: root.join("models"),
        cache_dir: root.join("cache"),
        tmp_dir: root.join("tmp"),
        store_dir: root.join("store"),
        offline: false,
        hf_endpoint: Some(HF_ENDPOINT.to_owned()),
        allow_private_network: false,
        ..HubConfig::default()
    }
}

/// Every byte under `dir`, its subfolders included; nothing for a missing one.
fn bytes_under(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => bytes_under(&entry.path()),
            Ok(_) => entry.metadata().map(|meta| meta.len()).unwrap_or(0),
            Err(_) => 0,
        })
        .sum()
}

pub struct LocalJev {
    root: PathBuf,
    engine: Engine,
    /// One ask reads at a time. The page sends its batches together, and olaya
    /// loads a model unlocked: the first asks after a launch would each load
    /// the ~600 MB weights, then share the CPU — one after the other they
    /// finish no later, in a fraction of the memory.
    asking: std::sync::Mutex<()>,
}

impl LocalJev {
    /// The engine over `root`, the app's own folder for the model: nothing is
    /// read or downloaded until asked.
    pub fn new(root: impl Into<PathBuf>) -> Result<Self, LocalError> {
        let root = root.into();
        let config = hub_config(&root);
        config
            .validate_layout()
            .map_err(|error| LocalError::Runtime(error.to_string()))?;
        let engine = Engine::builder()
            .builtin_families(BuiltinFamilies::all())
            .hub(config)
            .manifest(manifest())
            // One model, kept loaded once read: the first ask after a launch pays the load.
            .max_loaded(1)
            .build()
            .map_err(|error| LocalError::Runtime(error.to_string()))?;
        Ok(Self {
            root,
            engine,
            asking: std::sync::Mutex::new(()),
        })
    }

    fn model_dir(&self) -> PathBuf {
        self.root.join("models").join(MODEL)
    }

    /// Whether every file is in place at its expected size (their hashes were
    /// checked when they were downloaded).
    pub fn installed(&self) -> bool {
        let dir = self.model_dir();
        manifest().files.iter().all(|file| {
            std::fs::metadata(dir.join(&file.path))
                .map(|meta| meta.is_file() && Some(meta.len()) == file.size)
                .unwrap_or(false)
        })
    }

    /// Bytes on disk so far while a download runs, at most `total_bytes`: the
    /// staging folders and the model's own, the store left out (it is a second
    /// copy, made once the download is whole).
    pub fn received_bytes(&self) -> u64 {
        let seen = ["tmp", "cache"]
            .iter()
            .map(|dir| bytes_under(&self.root.join(dir)))
            .sum::<u64>()
            + bytes_under(&self.model_dir());
        seen.min(total_bytes())
    }

    /// Download and check the model (blocking: run it off the async runtime).
    /// olaya's content store keeps a second copy of every file; it is dropped
    /// once the files are in place, with the staging folders, so the model
    /// weighs its own size on disk and no more.
    pub fn download(&self) -> Result<(), LocalError> {
        let manifest = manifest();
        self.engine
            .hub()
            .pull(MODEL, Some(&manifest))
            .map_err(|error| LocalError::Runtime(error.to_string()))?;
        for spare in ["store", "cache", "tmp"] {
            let _ = std::fs::remove_dir_all(self.root.join(spare));
        }
        if self.installed() {
            Ok(())
        } else {
            Err(LocalError::Runtime("the download did not complete".into()))
        }
    }

    /// Unload the model and delete everything downloaded.
    pub fn remove(&self) -> Result<(), LocalError> {
        self.engine.unload(MODEL);
        match std::fs::remove_dir_all(&self.root) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(LocalError::Runtime(error.to_string())),
        }
    }

    /// One System One request answered here (blocking: run it off the async
    /// runtime), the reply's `model` set to `model` — the name the page keeps
    /// its reads under.
    pub fn answer(&self, body: &serde_json::Value, model: &str) -> Result<serde_json::Value, LocalError> {
        let request: SystemOneRequest = serde_json::from_value(body.clone())
            .map_err(|error| LocalError::Invalid(error.to_string()))?;
        if !self.installed() {
            return Err(LocalError::NotInstalled);
        }
        let questions = Questions::from(request.questions);
        // A panicked ask leaves nothing half-done to guard: the lock is taken back.
        let _turn = self.asking.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let response = self
            .engine
            .ask(MODEL, &request.state, &questions)
            .map_err(|error| match error {
                olaya::Error::Validation(report) => LocalError::Invalid(report.to_string()),
                other => LocalError::Runtime(other.to_string()),
            })?;
        let mut reply = serde_json::to_value(&response).map_err(|error| LocalError::Runtime(error.to_string()))?;
        reply["model"] = model.into();
        Ok(reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("jev-local-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn the_manifest_is_valid_and_pinned() {
        let manifest = manifest();
        manifest.validate().unwrap();
        assert_eq!(manifest.name, MODEL);
        assert_eq!(manifest.revision.as_deref().map(str::len), Some(40));
        assert!(manifest.files.iter().all(|file| file.sha256.as_deref().map(str::len) == Some(64) && file.size.is_some()));
        assert_eq!(total_bytes(), 605_529_340 + 3_583_596 + 3_836);
    }

    #[test]
    fn nothing_is_answered_before_the_download() {
        let root = scratch("empty");
        let local = LocalJev::new(&root).unwrap();
        assert!(!local.installed());
        assert_eq!(local.received_bytes(), 0);
        let body = json!({ "model": "openjev-local", "state": "s", "questions": { "q": { "type": "noul", "instructions": "?" } } });
        assert_eq!(local.answer(&body, "openjev-local"), Err(LocalError::NotInstalled));
        assert!(matches!(local.answer(&json!({ "state": "s" }), "m"), Err(LocalError::Invalid(_))));
        local.remove().unwrap();
    }

    /// The real model, downloaded (~610 MB) and asked: `JEV_LOCAL_ROOT=<dir>
    /// cargo test -p jev-local --release -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn the_real_model_answers_in_jevs_shape() {
        let root = std::env::var("JEV_LOCAL_ROOT").map(PathBuf::from).unwrap_or_else(|_| scratch("real"));
        let local = LocalJev::new(&root).unwrap();
        if !local.installed() {
            local.download().unwrap();
        }
        assert!(local.installed());
        let body = json!({
            "model": "openjev-local",
            "state": { "enemies": ["Zed: assassin, physical damage, dashes in and out", "Malphite: tank, engages with an unstoppable charge"] },
            "questions": {
                "armor": { "type": "noul", "instructions": "Does the enemy team mostly deal physical damage?" },
                "threat": { "type": "choice", "instructions": "Which enemy threatens a squishy carry most?", "criteria": { "zed": "Zed", "malphite": "Malphite" } },
                "engage": { "type": "score", "instructions": { "question": "How strong is this champion's engage?", "champion": "Malphite" }, "criteria": ["none", "some", "strong"] },
                // As the item reads ask it (`itemFactsRequest`): a noul with both sides described.
                "antiheal": { "type": "noul", "instructions": "Does `item` cut the healing of the enemies its holder hits? item: Executioner's Calling, applies Grievous Wounds on physical damage", "criteria": { "true": "It cuts their healing", "false": "It does nothing to their healing" } }
            }
        });
        let started = std::time::Instant::now();
        let reply = local.answer(&body, "openjev-local").unwrap();
        println!("{} ms\n{}", started.elapsed().as_millis(), serde_json::to_string_pretty(&reply).unwrap());
        assert_eq!(reply["model"], "openjev-local");
        let noul = reply["answers"]["armor"]["noul"].as_f64().unwrap();
        assert!((0.0..=1.0).contains(&noul));
        assert!(["zed", "malphite"].contains(&reply["answers"]["threat"]["choice"].as_str().unwrap()));
        let score = reply["answers"]["engage"]["score"].as_f64().unwrap();
        assert!((0.0..=2.0).contains(&score));
        let antiheal = reply["answers"]["antiheal"]["noul"].as_f64().unwrap();
        assert!((0.0..=1.0).contains(&antiheal));
    }
}
