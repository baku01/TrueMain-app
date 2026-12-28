//! OpenJev Verdict (github.com/Heman10x-NGU/Verdict-open-jev), run inside the
//! app instead of TypeSafe's paid Jev API.
//!
//! [`olaya`] does the work: its hub downloads the checkpoint the Verdict README
//! publishes (`heman10x/rlcd-modernbert-151m` on Hugging Face, a GLiClass
//! ModernBERT of 151M), pinned to one commit with every file checked against
//! its SHA-256 (`verdict.manifest.json`), and its engine answers System One
//! requests — Jev's own `{ model, state, questions }` in, `{ model, answers,
//! usage }` out — with candle, in this process: on the GPU where one is
//! compiled in and answers (Metal on macOS), else on the CPU.
//!
//! What differs from Verdict's Python runtime: olaya lays the labels and the
//! question out its own way (`<<LABEL>>label: meaning … <<SEP>>question state`,
//! no "insufficient evidence" label) and the probabilities are the model's raw
//! ones, without Verdict's per-option-count temperatures. The checkpoint is
//! the same; its calibration is not.

pub mod teacher;

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use olaya::candle_core::Device;
use olaya::{BuiltinFamilies, Engine, HubConfig, Questions, RepoManifest, RuntimeError, SystemOneRequest};
use sha2::{Digest, Sha256};

/// The name the model goes by here, and its folder under `models/`.
pub const MODEL: &str = "openjev-verdict";
const MANIFEST: &str = include_str!("verdict.manifest.json");
/// The official endpoint: olaya's default is a third-party mirror.
const HF_ENDPOINT: &str = "https://huggingface.co";
/// Beside the model's folder once every file matched its SHA-256: the pinned
/// revision, so a manifest bump checks its files again.
const VERIFIED: &str = "openjev-verdict.verified";

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum LocalError {
    #[error("the local Jev model is not downloaded")]
    NotInstalled,
    /// Its files did not match their SHA-256 and were deleted. The message
    /// says "not downloaded" too: the page sends both to Settings.
    #[error("the local Jev model is not downloaded: its files were damaged and are deleted, download it again")]
    Damaged,
    /// The request itself is wrong, or too long for the model: asked again,
    /// it fails again.
    #[error("local Jev refused the request: {0}")]
    Invalid(String),
    /// Dropped from the queue by `cancel`: the page gave up on it.
    #[error("local Jev ask cancelled")]
    Cancelled,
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

/// Settings can inspect a download without ever selecting a device.
pub fn inventory(root: &Path, leftovers: bool) -> (bool, u64) {
    let dir = root.join("models").join(MODEL);
    let installed = manifest().files.iter().all(|file| {
        std::fs::metadata(dir.join(&file.path))
            .map(|meta| meta.is_file() && Some(meta.len()) == file.size)
            .unwrap_or(false)
    });
    let spare = if leftovers && !installed { bytes_under(root) } else { 0 };
    (installed, spare)
}

/// Removing a cold installation needs no device or reader.
pub fn remove_files(root: &Path) -> Result<(), LocalError> {
    match std::fs::remove_dir_all(root) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(LocalError::Runtime(error.to_string())),
    }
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

/// The bytes a file holds on disk: its allocated blocks where the system
/// tells them, so a file the downloader created at its full length and is
/// still filling counts what it got so far.
fn stored(meta: &std::fs::Metadata) -> u64 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        meta.len().min(meta.blocks() * 512)
    }
    #[cfg(not(unix))]
    {
        meta.len()
    }
}

/// Every byte stored under `dir`, its subfolders included; nothing for a missing one.
fn bytes_under(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => bytes_under(&entry.path()),
            Ok(_) => entry.metadata().map(|meta| stored(&meta)).unwrap_or(0),
            Err(_) => 0,
        })
        .sum()
}

fn sha256_of(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// What olaya's failure means for the page: a request the model cannot read
/// as asked — too long, malformed, an unsupported question — is refused
/// (asked again, it fails again); anything else failed while reading.
fn local_error(error: olaya::Error) -> LocalError {
    let message = error.to_string();
    let refused = match &error {
        olaya::Error::Validation(_) | olaya::Error::Decision(_) => true,
        olaya::Error::Model { source, .. } => matches!(
            source,
            RuntimeError::InvalidRequest { .. }
                | RuntimeError::TooManyOptions { .. }
                | RuntimeError::InputTooLong { .. }
                | RuntimeError::StateTruncated { .. }
                | RuntimeError::Unsupported { .. }
        ),
        _ => false,
    };
    if refused {
        LocalError::Invalid(message)
    } else {
        LocalError::Runtime(message)
    }
}

/// The engine and where it reads.
struct Reader {
    engine: Engine,
    gpu: bool,
}

fn open_reader(root: &Path, device: Device) -> Result<Reader, LocalError> {
    let config = hub_config(root);
    config
        .validate_layout()
        .map_err(|error| LocalError::Runtime(error.to_string()))?;
    let gpu = !matches!(device, Device::Cpu);
    let engine = Engine::builder()
        .builtin_families(BuiltinFamilies::all())
        .hub(config)
        .manifest(manifest())
        // One model, kept loaded once read: the first ask after a launch pays the load.
        .max_loaded(1)
        .device(device)
        .build()
        .map_err(|error| LocalError::Runtime(error.to_string()))?;
    Ok(Reader { engine, gpu })
}

/// Each batch has its own deadline, including time spent waiting for the reader.
#[derive(Clone)]
pub struct Ticket {
    deadline: Instant,
    cancelled: Arc<AtomicBool>,
}

impl Ticket {
    pub fn new(timeout: Duration) -> Self {
        Self { deadline: Instant::now() + timeout, cancelled: Arc::default() }
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }

    pub fn expired(&self) -> bool {
        Instant::now() >= self.deadline
    }

    pub fn remaining(&self) -> Duration {
        self.deadline.saturating_duration_since(Instant::now())
    }

    pub fn stopped(&self) -> bool {
        self.cancelled.load(Ordering::SeqCst) || self.expired()
    }

    pub fn check(&self) -> Result<(), LocalError> {
        if self.expired() {
            return Err(LocalError::Runtime("local Jev timed out".into()));
        }
        if self.stopped() {
            return Err(LocalError::Cancelled);
        }
        Ok(())
    }
}

pub struct LocalJev {
    root: PathBuf,
    /// Behind a lock, so one ask reads at a time: the page sends its batches
    /// together, and olaya loads a model unlocked — the first asks after a
    /// launch would each load the ~600 MB weights, then share the device. One
    /// after the other they finish no later, in a fraction of the memory.
    reader: Mutex<Reader>,
}

impl LocalJev {
    /// The engine over `root`, the app's own folder for the model, on the
    /// GPU when one is compiled in and found: nothing is read or downloaded
    /// until asked.
    pub fn new(root: impl Into<PathBuf>) -> Result<Self, LocalError> {
        Self::on(root, olaya::olaya_candle::device::preferred())
    }

    /// The engine over `root` on the CPU alone.
    pub fn on_cpu(root: impl Into<PathBuf>) -> Result<Self, LocalError> {
        Self::on(root, Device::Cpu)
    }

    fn on(root: impl Into<PathBuf>, device: Device) -> Result<Self, LocalError> {
        let root = root.into();
        let reader = open_reader(&root, device)?;
        Ok(Self {
            root,
            reader: Mutex::new(reader),
        })
    }

    fn reader(&self) -> std::sync::MutexGuard<'_, Reader> {
        // A panicked ask leaves nothing half-done to guard: the lock is taken back.
        self.reader.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Where the model reads: "gpu" or "cpu".
    pub fn device(&self) -> &'static str {
        if self.reader().gpu { "gpu" } else { "cpu" }
    }

    fn model_dir(&self) -> PathBuf {
        self.root.join("models").join(MODEL)
    }

    fn verified_path(&self) -> PathBuf {
        self.root.join("models").join(VERIFIED)
    }

    /// Whether every file is in place at its expected size; their SHA-256 is
    /// checked once, before the first read (`verify`).
    pub fn installed(&self) -> bool {
        inventory(&self.root, false).0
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

    /// Bytes on disk that are not a usable model: what a download cut short
    /// left behind, for Settings to offer deleting. Nothing once installed.
    pub fn leftover_bytes(&self) -> u64 {
        if self.installed() {
            0
        } else {
            bytes_under(&self.root)
        }
    }

    /// Every file against its SHA-256, once: a match is written down
    /// (`VERIFIED`, the revision), a mismatch deletes the model.
    fn verify(&self) -> Result<(), LocalError> {
        let manifest = manifest();
        let revision = manifest.revision.clone().unwrap_or_default();
        let marker = self.verified_path();
        if std::fs::read_to_string(&marker).is_ok_and(|seen| seen == revision) {
            return Ok(());
        }
        let dir = self.model_dir();
        let sound = manifest.files.iter().all(|file| match &file.sha256 {
            Some(expected) => sha256_of(&dir.join(&file.path)).is_ok_and(|seen| seen.eq_ignore_ascii_case(expected)),
            None => true,
        });
        if !sound {
            let _ = std::fs::remove_dir_all(&dir);
            let _ = std::fs::remove_file(&marker);
            return Err(LocalError::Damaged);
        }
        std::fs::write(&marker, revision).map_err(|error| LocalError::Runtime(error.to_string()))
    }

    /// Download and check the model (blocking: run it off the async runtime).
    /// olaya's content store keeps a second copy of every file; it is dropped
    /// once the files are in place, with the staging folders, so the model
    /// weighs its own size on disk and no more. A download that fails leaves
    /// nothing behind.
    pub fn download(&self) -> Result<(), LocalError> {
        let manifest = manifest();
        let pulled = self
            .reader()
            .engine
            .hub()
            .pull(MODEL, Some(&manifest))
            .map(|_| ())
            .map_err(|error| LocalError::Runtime(error.to_string()));
        for spare in ["store", "cache", "tmp"] {
            let _ = std::fs::remove_dir_all(self.root.join(spare));
        }
        let checked = pulled.and_then(|()| {
            if self.installed() {
                self.verify()
            } else {
                Err(LocalError::Runtime("the download did not complete".into()))
            }
        });
        if checked.is_err() {
            let _ = std::fs::remove_dir_all(self.model_dir());
            let _ = std::fs::remove_file(self.verified_path());
        }
        checked
    }

    /// Unload the model and delete everything downloaded, a cut-short download included.
    pub fn remove(&self) -> Result<(), LocalError> {
        self.reader().engine.unload(MODEL);
        remove_files(&self.root)
    }

    /// Free the loaded weights (~600 MB); the next ask loads them again.
    pub fn unload(&self) {
        self.reader().engine.unload(MODEL);
    }

    pub fn ticket(&self) -> Ticket {
        Ticket::new(Duration::from_secs(120))
    }

    /// One System One request answered here (blocking: run it off the async
    /// runtime), the reply's `model` set to `model` — the name the page keeps
    /// its reads under. `ticket` from `ticket`, taken before it queued. When
    /// the GPU fails to read, the engine moves to the CPU and reads again.
    pub fn answer(&self, body: &serde_json::Value, model: &str, ticket: Ticket) -> Result<serde_json::Value, LocalError> {
        ticket.check()?;
        let stop = ticket.clone();
        olaya::olaya_candle::families::gliclass::with_stop_check(
            Arc::new(move || stop.stopped()),
            || self.read(body, model, &ticket),
        )
    }

    fn read(&self, body: &serde_json::Value, model: &str, ticket: &Ticket) -> Result<serde_json::Value, LocalError> {
        let request: SystemOneRequest = serde_json::from_value(body.clone())
            .map_err(|error| LocalError::Invalid(error.to_string()))?;
        if !self.installed() {
            return Err(LocalError::NotInstalled);
        }
        let questions = Questions::from(request.questions);
        let mut reader = self.reader();
        ticket.check()?;
        self.verify()?;
        ticket.check()?;
        let mut asked = reader.engine.ask(MODEL, &request.state, &questions).map_err(local_error);
        ticket.check()?;
        if reader.gpu && matches!(asked, Err(LocalError::Runtime(_))) {
            reader.engine.unload(MODEL);
            ticket.check()?;
            let cpu = open_reader(&self.root, Device::Cpu)?;
            ticket.check()?;
            *reader = cpu;
            asked = reader.engine.ask(MODEL, &request.state, &questions).map_err(local_error);
            ticket.check()?;
        }
        let response = asked?;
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
    fn cancelling_after_the_first_group_stops_the_next_pass() {
        use olaya::olaya_candle::families::gliclass::{checked_groups, with_stop_check};

        let ticket = Ticket::new(Duration::from_secs(120));
        let stop = ticket.clone();
        let mut passes = 0;
        let result = with_stop_check(Arc::new(move || stop.stopped()), || {
            checked_groups(&[1024; 5]).try_for_each(|range| {
                let range = range?;
                passes += 1;
                assert_eq!(range, 0..4);
                ticket.cancel();
                Ok::<_, olaya::olaya_candle::ModelError>(())
            })
        });
        assert!(result.is_err());
        assert_eq!(passes, 1);
        assert!(checked_groups(&[1024; 5]).all(|group| group.is_ok()));
    }

    #[test]
    fn cancellation_is_per_batch_and_a_queue_timeout_precedes_any_read() {
        let local = LocalJev::on_cpu(scratch("tickets")).unwrap();
        let first = local.ticket();
        let other = local.ticket();
        first.clone().cancel();
        assert_eq!(local.answer(&json!({}), "m", first), Err(LocalError::Cancelled));
        assert!(other.check().is_ok());
        assert!(Ticket::new(Duration::ZERO).check().is_err());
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
        assert_eq!(local.answer(&body, "openjev-local", local.ticket()), Err(LocalError::NotInstalled));
        assert!(matches!(local.answer(&json!({ "state": "s" }), "m", local.ticket()), Err(LocalError::Invalid(_))));
        assert_eq!(local.leftover_bytes(), 0);
        local.remove().unwrap();
    }

    #[test]
    fn a_request_the_model_cannot_read_is_refused_not_failed() {
        let truncated = olaya::Error::Model { model: MODEL.into(), source: RuntimeError::StateTruncated { model: MODEL.into() } };
        assert!(matches!(local_error(truncated), LocalError::Invalid(_)));
        let options = olaya::Error::Model { model: MODEL.into(), source: RuntimeError::TooManyOptions { question: "q".into(), options: 40, limit: 25 } };
        assert!(matches!(local_error(options), LocalError::Invalid(_)));
        let load = olaya::Error::Model { model: MODEL.into(), source: RuntimeError::LoadFailed { message: "no weights".into() } };
        assert!(matches!(local_error(load), LocalError::Runtime(_)));
    }

    #[test]
    fn files_are_hashed_whole() {
        let dir = scratch("hash");
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("abc");
        std::fs::write(&file, "abc").unwrap();
        assert_eq!(sha256_of(&file).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_damaged_model_reads_as_not_downloaded() {
        // The page sends both to Settings by these words (`failureOf` in `jev-ask.ts`).
        assert!(LocalError::NotInstalled.to_string().contains("local Jev model is not downloaded"));
        assert!(LocalError::Damaged.to_string().contains("local Jev model is not downloaded"));
    }

    /// A lane read as the page sends it: both kits in the state (~700 tokens
    /// a row), one question a rune page.
    fn lane_batch(rows: usize) -> serde_json::Value {
        let ability = "Deals magic damage to enemies in a line, then returns, dealing true damage on the way back. Each hit heals her for a part of the damage dealt, more against champions. Cooldown 7 seconds, 65 mana, range 970. ";
        let kit = |name: &str| json!({ "name": name, "classes": "Mage, Assassin", "abilities": {
            "P — Essence Theft": ability, "Q — Orb of Deception": ability, "W — Fox-Fire": ability, "E — Charm": ability, "R — Spirit Rush": ability } });
        let questions: serde_json::Map<String, serde_json::Value> = (0..rows)
            .map(|row| (format!("r_{row}"), json!({ "type": "score",
                "instructions": format!("How well does `runePage` suit ourChampion laning against Viego? runePage: page {row}: Electrocute, Taste of Blood, Eyeball Collection, Ultimate Hunter, Manaflow Band, Transcendence"),
                "criteria": ["It does little for this lane", "Workable in this lane", "Made for this lane"] })))
            .collect();
        json!({ "model": "openjev-local", "state": { "ourChampion": kit("Ahri"), "laneOpponent": kit("Viego") }, "questions": questions })
    }

    /// Timed on `local`'s device, under a deadline of `limit`: tokens and milliseconds.
    fn time_a_lane_batch(local: &LocalJev, rows: usize, limit: Duration) -> (u64, u128) {
        let body = lane_batch(rows);
        let started = Instant::now();
        let reply = local.answer(&body, "openjev-local", Ticket::new(limit)).unwrap();
        let elapsed = started.elapsed().as_millis();
        assert_eq!(reply["answers"].as_object().unwrap().len(), rows);
        (reply["usage"]["input_tokens"].as_u64().unwrap_or(0), elapsed)
    }

    fn real_root() -> PathBuf {
        std::env::var("JEV_LOCAL_ROOT").map(PathBuf::from).unwrap_or_else(|_| scratch("real"))
    }

    /// Far past the app's deadline: a CPU read is measured, not cut.
    const MEASURE: Duration = Duration::from_secs(900);

    /// How long a batch takes, on the GPU where there is one and on the CPU:
    /// `JEV_LOCAL_ROOT=<dir> cargo test -p jev-local --release -- --ignored --nocapture`.
    /// The GPU has to answer within the app's deadline. A CPU slower than that
    /// reports its time and raises a CI warning instead of only timing out.
    #[test]
    #[ignore]
    fn the_real_model_reads_a_batch_in_time() {
        let root = real_root();
        for local in [LocalJev::new(&root).unwrap(), LocalJev::on_cpu(&root).unwrap()] {
            if !local.installed() {
                local.download().unwrap();
            }
            let deadline = local.ticket().remaining();
            let limit = if local.device() == "gpu" { deadline } else { MEASURE };
            // The first ask loads the weights: timed apart.
            let (_, load) = time_a_lane_batch(&local, 1, limit);
            let (tokens, ms) = time_a_lane_batch(&local, 24, limit);
            println!(
                "device {}: first ask (load) {load} ms; 24 lane rows, {tokens} tokens, {ms} ms, {:.0} tokens/s",
                local.device(),
                tokens as f64 * 1000.0 / ms.max(1) as f64
            );
            if ms > deadline.as_millis() {
                println!("::warning title=Local Jev on {}::24 lane rows took {ms} ms, past the app's request deadline", local.device());
            }
        }
    }

    /// The deadline ends a batch the model is in the middle of reading.
    #[test]
    #[ignore]
    fn the_deadline_ends_a_batch_being_read() {
        use olaya::olaya_candle::families::gliclass::checked_groups;

        let local = LocalJev::on_cpu(real_root()).unwrap();
        if !local.installed() {
            local.download().unwrap();
        }
        time_a_lane_batch(&local, 1, MEASURE);
        let (row_tokens, one_row) = time_a_lane_batch(&local, 1, MEASURE);
        // The deadline is only looked at between passes, so the pass under way is
        // read to its end: time one full pass, as many rows as the engine packs.
        let full = checked_groups(&[row_tokens as usize; 48]).next().unwrap().unwrap().len();
        let (_, one_pass) = time_a_lane_batch(&local, full, MEASURE);
        let one_pass = Duration::from_millis(one_pass as u64);
        // 48 rows are about ten passes: two rows' time runs out in the first.
        let limit = Duration::from_millis(2 * one_row as u64);
        let started = Instant::now();
        let reply = local.answer(&lane_batch(48), "openjev-local", Ticket::new(limit));
        let elapsed = started.elapsed();
        assert_eq!(reply, Err(LocalError::Runtime("local Jev timed out".into())));
        // The error alone would also follow a batch read to the end: the time tells them apart.
        assert!(elapsed < one_pass * 3, "the passes left were read: {elapsed:?}, one pass of {full} rows {one_pass:?}");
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
        let reply = local.answer(&body, "openjev-local", local.ticket()).unwrap();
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
