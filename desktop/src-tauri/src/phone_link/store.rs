//! What the phone link keeps: whether it is on, this desktop's static key and
//! the phones paired with it (`phone-link.json` in the app's config folder,
//! readable by the player's account only), and the pairing tokens on screen.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use phone_link::crypto::{b64, unb64, TOKEN_LEN};
use phone_link::server::{PairedPhone, Registry};
use phone_link::KeyPair;
use serde::{Deserialize, Serialize};

const FILE: &str = "phone-link.json";

/// How long a QR code pairs: long enough to find the phone and open the app.
pub const TOKEN_LIFETIME: Duration = Duration::from_secs(5 * 60);
/// QR codes live at once; showing a new one retires the oldest.
const LIVE_TOKENS: usize = 4;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Phone {
    pub phone_id: String,
    /// The phone's static key, base64url.
    pub key: String,
    pub name: String,
    pub platform: String,
    /// Unix seconds.
    pub paired_at: u64,
    pub last_seen_at: u64,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct File {
    enabled: bool,
    /// This desktop's static X25519 secret, base64url. Forgetting every phone rotates it.
    secret: Option<String>,
    phones: Vec<Phone>,
}

impl File {
    /// A bad phone or setting must not erase the desktop key or the other
    /// phones. Leave the original bytes alone until the next actual change.
    fn read(bytes: &[u8]) -> Option<Self> {
        if let Ok(file) = serde_json::from_slice::<Self>(bytes) {
            return Some(file);
        }
        // Keep duplicate or ambiguous keys a hard error even during recovery.
        #[derive(Deserialize)]
        struct Recoverable {
            secret: String,
            #[serde(default)]
            enabled: serde_json::Value,
            #[serde(default)]
            phones: serde_json::Value,
        }
        let value: Recoverable = serde_json::from_slice(bytes).ok()?;
        let phones = value.phones.as_array()
            .into_iter()
            .flatten()
            .filter_map(|phone| serde_json::from_value(phone.clone()).ok())
            .collect();
        Some(Self {
            enabled: value.enabled.as_bool().unwrap_or(false),
            secret: Some(value.secret),
            phones,
        })
    }
}

pub struct Store {
    /// `None` when the app has no config folder: the link then works for the
    /// session, its key and phones kept in memory only.
    path: Option<PathBuf>,
    file: File,
    keys: KeyPair,
    tokens: Vec<([u8; TOKEN_LEN], Instant)>,
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

impl Store {
    pub fn load(dir: Option<&Path>) -> Self {
        let mut path = dir.map(|dir| dir.join(FILE));
        let mut file: File = match path.as_ref().map(std::fs::read) {
            Some(Ok(bytes)) => File::read(&bytes).unwrap_or_else(|| {
                tracing::warn!("could not decode the phone link, preserving the original file");
                path = None;
                File::default()
            }),
            Some(Err(error)) if error.kind() != std::io::ErrorKind::NotFound => {
                // An unreadable file may still contain a valid identity.
                tracing::warn!(%error, "could not read the phone link");
                path = None;
                File::default()
            }
            _ => File::default(),
        };
        let saved = file.secret.as_deref().and_then(|s| unb64::<32>(s).ok());
        let keys = match saved {
            Some(secret) => KeyPair::from_secret(secret),
            None => {
                let keys = KeyPair::generate();
                file.secret = Some(b64(&keys.secret_bytes()));
                // A desktop with a new key knows none of the old phones.
                file.phones.clear();
                keys
            }
        };
        let store = Self {
            path,
            file,
            keys,
            tokens: Vec::new(),
        };
        if saved.is_none() {
            store.save();
        }
        store
    }

    fn save(&self) {
        let Some(path) = &self.path else { return };
        if let Err(error) = write_private(path, &self.file) {
            tracing::warn!(%error, "could not save the phone link");
        }
    }

    pub fn keys(&self) -> &KeyPair {
        &self.keys
    }

    pub fn enabled(&self) -> bool {
        self.file.enabled
    }

    pub fn set_enabled(&mut self, enabled: bool) {
        if self.file.enabled == enabled {
            return;
        }
        self.file.enabled = enabled;
        self.save();
    }

    pub fn phones(&self) -> &[Phone] {
        &self.file.phones
    }

    pub fn forget(&mut self, phone_id: &str) -> bool {
        let before = self.file.phones.len();
        self.file.phones.retain(|p| p.phone_id != phone_id);
        let removed = self.file.phones.len() != before;
        if removed {
            self.save();
        }
        removed
    }

    /// Every phone forgotten and a new key: a QR code photographed earlier,
    /// or a phone given away, can no longer reach this desktop.
    pub fn reset(&mut self) {
        self.keys = KeyPair::generate();
        self.file.secret = Some(b64(&self.keys.secret_bytes()));
        self.file.phones.clear();
        self.tokens.clear();
        self.save();
    }

    pub fn touch(&mut self, phone_id: &str) {
        if let Some(phone) = self.file.phones.iter_mut().find(|p| p.phone_id == phone_id) {
            let seen = now();
            if phone.last_seen_at != seen {
                phone.last_seen_at = seen;
                self.save();
            }
        }
    }

    /// A fresh single-use token for a QR code.
    pub fn issue_token(&mut self) -> [u8; TOKEN_LEN] {
        self.drop_expired();
        if self.tokens.len() >= LIVE_TOKENS {
            self.tokens.remove(0);
        }
        let token = phone_link::crypto::random();
        self.tokens.push((token, Instant::now() + TOKEN_LIFETIME));
        token
    }

    fn drop_expired(&mut self) {
        let now = Instant::now();
        self.tokens.retain(|(_, expires)| *expires > now);
    }
}

impl Registry for Store {
    fn phone_key(&self, phone_id: &str) -> Option<[u8; 32]> {
        let phone = self.file.phones.iter().find(|p| p.phone_id == phone_id)?;
        unb64::<32>(&phone.key).ok()
    }

    fn spend_token(&mut self, token: &[u8; TOKEN_LEN]) -> bool {
        self.drop_expired();
        // Compared in constant time: the token is the pairing's only secret.
        let found = self.tokens.iter().position(|(live, _)| {
            live.iter()
                .zip(token)
                .fold(0u8, |diff, (a, b)| diff | (a ^ b))
                == 0
        });
        match found {
            Some(index) => {
                self.tokens.remove(index);
                true
            }
            None => false,
        }
    }

    fn pair(&mut self, phone: PairedPhone) {
        let now = now();
        self.file.phones.retain(|p| p.phone_id != phone.phone_id);
        self.file.phones.push(Phone {
            phone_id: phone.phone_id,
            key: b64(&phone.key),
            name: phone.name,
            platform: phone.platform,
            paired_at: now,
            last_seen_at: now,
        });
        self.save();
    }
}

fn write_private(path: &Path, file: &File) -> std::io::Result<()> {
    let text = serde_json::to_string_pretty(file).map_err(std::io::Error::other)?;
    crate::private_file::write(path, text.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (Store, PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "truemain-phone-link-{}",
            phone_link::crypto::b64(&phone_link::crypto::random::<8>())
        ));
        (Store::load(Some(&dir)), dir)
    }

    #[test]
    fn loading_and_reapplying_the_same_settings_leave_the_file_alone() {
        let (_, dir) = store();
        let path = dir.join(FILE);
        // Whitespace survives a read, but not a rewrite.
        let kept = format!("{}\n", std::fs::read_to_string(&path).unwrap());
        std::fs::write(&path, &kept).unwrap();
        let mut again = Store::load(Some(&dir));
        again.set_enabled(false);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), kept);
        again.set_enabled(true);
        assert!(Store::load(Some(&dir)).enabled());
        std::fs::write(&path, r#"{"secret":"broken"}"#).unwrap();
        let repaired = Store::load(Some(&dir));
        assert_eq!(repaired.keys().public(), Store::load(Some(&dir)).keys().public());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_bad_phone_does_not_rotate_the_key_or_forget_a_good_phone() {
        let (mut store, dir) = store();
        let path = dir.join(FILE);
        store.pair(PairedPhone {
            phone_id: "p".repeat(22),
            key: [5; 32],
            name: "Pixel".into(),
            platform: "android".into(),
        });
        let mut value = serde_json::to_value(&store.file).unwrap();
        let mut damaged = value["phones"][0].clone();
        damaged["phoneId"] = "other".into();
        damaged.as_object_mut().unwrap().remove("lastSeenAt");
        value["phones"].as_array_mut().unwrap().push(damaged);
        let original = serde_json::to_vec(&value).unwrap();
        std::fs::write(&path, &original).unwrap();
        let mut recovered = Store::load(Some(&dir));
        assert_eq!(recovered.keys().public(), store.keys().public());
        assert_eq!(recovered.phone_key(&"p".repeat(22)), Some([5; 32]));
        assert_eq!(std::fs::read(&path).unwrap(), original);
        recovered.set_enabled(true);
        let again = Store::load(Some(&dir));
        assert_eq!(again.keys().public(), store.keys().public());
        assert_eq!(again.phone_key(&"p".repeat(22)), Some([5; 32]));
        let ambiguous = format!(r#"{{"secret":"{}","secret":"broken"}}"#, b64(&store.keys().secret_bytes()));
        std::fs::write(&path, &ambiguous).unwrap();
        Store::load(Some(&dir)).set_enabled(true);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), ambiguous);
        std::fs::write(&path, b"{").unwrap();
        Store::load(Some(&dir)).set_enabled(true);
        assert_eq!(std::fs::read(&path).unwrap().as_slice(), b"{");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_failed_read_does_not_replace_the_stored_identity() {
        let (_, dir) = store();
        let path = dir.join(FILE);
        std::fs::remove_file(&path).unwrap();
        std::fs::create_dir(&path).unwrap();
        let store = Store::load(Some(&dir));
        assert!(store.path.is_none());
        assert!(path.is_dir());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_token_pairs_once() {
        let (mut store, dir) = store();
        let token = store.issue_token();
        assert!(store.spend_token(&token));
        assert!(!store.spend_token(&token));
        assert!(!store.spend_token(&[0; TOKEN_LEN]));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn keeps_its_key_and_phones_across_launches() {
        let (mut store, dir) = store();
        store.pair(PairedPhone {
            phone_id: "p".repeat(22),
            key: [5; 32],
            name: "Pixel".into(),
            platform: "android".into(),
        });
        let public = store.keys().public();
        let again = Store::load(Some(&dir));
        assert_eq!(again.keys().public(), public);
        assert_eq!(again.phone_key(&"p".repeat(22)), Some([5; 32]));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_reset_forgets_every_phone_and_changes_the_key() {
        let (mut store, dir) = store();
        store.pair(PairedPhone {
            phone_id: "p".repeat(22),
            key: [5; 32],
            name: "Pixel".into(),
            platform: "android".into(),
        });
        let public = store.keys().public();
        store.reset();
        assert_ne!(store.keys().public(), public);
        assert!(store.phones().is_empty());
        let _ = std::fs::remove_dir_all(dir);
    }
}
