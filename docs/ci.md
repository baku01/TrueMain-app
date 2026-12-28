# CI/CD

The configuration files under `.github/` carry no comments on purpose. This page explains the workflows.

## Desktop build

| Trigger | What it does |
| ------- | ------------ |
| Push to any branch but `develop`/`master`, when `desktop/`, `web/layers/common/` or `web/shared/` changed (Markdown aside), or manual | Builds the desktop app for macOS and Windows and keeps each installer as an artifact; a push to `main` also publishes them as the repository's latest release |

- **Jobs.** `build` runs once per platform (a matrix); `release` runs after both (even if one failed), on `main` only (a push or a manual run).
- **macOS.** `macos-15`: the Swift capture helper (`desktop/capture/macos`, ScreenCaptureKit) built universal (arm64 + x86_64) and ad-hoc signed, then `tauri build --target universal-apple-darwin --bundles app,dmg`. The bundle must hold an executable `truemain-capture` and pass `codesign --verify --deep --strict`.
- **Windows.** `windows-2025`: the Rust capture helper (`-p truemain-capture`) copied to `src-tauri/binaries/` under its target-triple name, declared as an external binary through the throwaway config, then `tauri build --bundles nsis`.
- **Both.** Node 24 with the npm cache keyed on `desktop/app/package-lock.json`, stable Rust, the Rust cache over the `desktop` workspace. `createUpdaterArtifacts` is switched off through a throwaway `desktop/flavor.json`: the updater artifacts need the original owner's signing key, and these builds use no secret.
- **Artifacts.** One per platform, kept 14 days: `truemain-macOS-AppleSilicon-<sha>` (`TrueMain-macOS-AppleSilicon.dmg`, native on M1/M2…), `truemain-macOS-Intel-<sha>` (`TrueMain-macOS-Intel.dmg`) and `truemain-Windows-<sha>` (`TrueMain-Windows-setup.exe`). Each Mac's update is its own bundle: `latest.json` points `darwin-aarch64` and `darwin-x86_64` at their own `.app.tar.gz`.
- **Release.** On `main`, the `latest` release is deleted and recreated with the installers of whichever platforms built — one platform failing does not keep the other's out — so `releases/latest/download/TrueMain-macOS-AppleSilicon.dmg`, `…/TrueMain-macOS-Intel.dmg` and `…/TrueMain-Windows-setup.exe` are stable links. It needs `contents: write` and nothing else. The `latest` tag is moved to the built commit with `git push --force` (the checkout's credentials) before `gh release create --verify-tag`, rather than letting the releases API create it: the API answered `403 Resource not accessible by integration` on the first run, and a git push names its refusal.
- **Signing.** Neither installer is signed or notarised: macOS asks to confirm the first opening (`xattr -cr /Applications/TrueMain.app`), Windows SmartScreen shows "unknown publisher".
- **Concurrency.** A new push to a branch cancels that branch's build in progress.

## Android build

`.github/workflows/android-build.yml` runs on pushes to every branch except `develop` and `master`
when files under `mobile/` or the workflow itself change. Markdown changes alone do not trigger it.
It also supports manual runs.

The build runs the debug JVM suite and assembles the release APK. A temporary Gradle init script
excludes only `ScreenshotTest`, so new unit tests run automatically. Only `main` receives the
release signing credentials and publishes `android-latest` after a successful build. Other branches
use the debug signing fallback and keep the APK as a workflow artifact.

The separate screenshot job uses Robolectric and Roborazzi with live data and images. Network
failures do not block the build or publication. The job uploads available PNGs from
`mobile/screenshots/` even after a partial run. Both artifacts are retained for 14 days.

## Damage patch

`.github/workflows/damage-patch.yml` compares the game files with what a person reviewed for the damage calculator. It
installs nothing: Node 24 runs `desktop/app/scripts/damage-patch.mjs` directly.

| Trigger | Job |
| ------- | --- |
| Push to any branch but `develop`/`master` that touches the fingerprints, the pins, the reviewed file, the script or the workflow | `check` uploads a candidate, then fails if the committed file does not match the patch it names |
| Manual | `accept` compares a patch, accepts what you name and uploads the resulting file |
| Every day at 09:17 UTC | `watch` compares the newest published patch and the test server, and keeps one issue per patch |

- **Artifacts.** `damage-reviewed`, 14 days: `reviewed.json` to commit and `report.md` to read. `watch` keeps its own as
  `damage-report-newest` and `damage-report-pbe`, 90 days, because an issue may hold only part of the report. No job commits.
- **Permissions.** Read only, except `watch`, which writes issues. It uses the workflow's own token and no secret.
- **Issues.** `watch` updates an open issue and leaves a closed one closed. It does not add issues to the project board.
- **After the merge.** GitHub offers manual runs and schedules only for workflows on the default branch, so `accept` and
  `watch` start working once this file is there. `check` runs on any branch.

How to review a patch is in [damage-patch.md](damage-patch.md).

## Workflows that were removed

The repository used to carry the original project's full pipeline: CI, CodeQL, SonarQube Cloud, the Claude review, image
builds, deploys to its VPS, migrations, the edge proxy, load tests and the desktop release and promotion workflows. They
depended on infrastructure and secrets that belong to the original owner, and were deleted. They stay in the git history,
with their explanation in the previous version of this page (commit `31e383b7` and earlier).
