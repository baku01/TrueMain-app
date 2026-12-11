//! Files that hold a secret: the Jev key, the phone link's static key.
//!
//! Written whole or not at all, and readable by the player's account alone
//! from the moment they exist — a file created with the default mode and
//! narrowed after would be readable by anyone for the time in between.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;

/// Write `contents` to `path`: into a fresh file beside it (owner-only on
/// Unix), then renamed over it, so a crash mid-write leaves the old file.
pub fn write(path: &Path, contents: &[u8]) -> io::Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::other("a private file needs a folder"))?;
    fs::create_dir_all(dir)?;
    let name = path
        .file_name()
        .ok_or_else(|| io::Error::other("a private file needs a name"))?;
    let mut temporary_name = name.to_os_string();
    temporary_name.push(".tmp");
    let temporary = dir.join(temporary_name);

    // A leftover from a crash may carry looser permissions: it goes, and the
    // file is created anew, never opened through whatever stands there.
    match fs::remove_file(&temporary) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let written = options.open(&temporary).and_then(|mut file| {
        file.write_all(contents)?;
        file.sync_all()
    });
    if let Err(error) = written.and_then(|()| fs::rename(&temporary, path)) {
        let _ = fs::remove_file(&temporary);
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_the_file_whole_and_owner_only() {
        let dir = std::env::temp_dir().join(format!("truemain-private-{}", std::process::id()));
        let path = dir.join("secret");
        write(&path, b"first").unwrap();
        // A stale temporary file from a crash does not block the next write.
        fs::write(dir.join("secret.tmp"), b"stale").unwrap();
        write(&path, b"second").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"second");
        assert!(!dir.join("secret.tmp").exists());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&path).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        let _ = fs::remove_dir_all(dir);
    }
}
