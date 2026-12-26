# Releasing Rig

A release is a GitHub Release with the Windows installer attached. Pushing a version tag builds and publishes it.

## Before the first release

Set the repository variable `RIG_API_URL` to the server's address ending in `/api`, like `https://rig.<you>.workers.dev/api` (GitHub, Settings, Secrets and variables, Actions, Variables). The installer is built to sign in to that address, so the release fails straight away without it. [deploy.md](deploy.md) covers putting the server online.

## Cutting a release

1. Pick the version and write it everywhere: `pnpm version:set 0.2.0`. That changes every `package.json`, `tauri.conf.json`, the desktop crate's `Cargo.toml` and `Cargo.lock`, and the helper's `RigHelper.csproj`. `pnpm version:check` says whether they all agree.
2. Commit that on a branch, open a pull request and merge it into `main`.
3. Tag the merged commit and push the tag:
   ```
   git checkout main && git pull
   git tag v0.2.0
   git push origin v0.2.0
   ```
4. Watch Actions, Release. When it's done the release is under Releases, with the notes written for you.

You can also release without pushing a tag yourself: Actions, Release, Run workflow on main, and give the new tag. The workflow checks the version, tags main and publishes. To build and publish a tag again (say a step failed), do the same with the existing tag. Running it again for a tag that already has a release replaces its files and keeps its notes.

A tag with a hyphen, like `v0.2.0-beta.1`, is published as a pre-release.

## What the workflow does

[`.github/workflows/release.yml`](../.github/workflows/release.yml):

1. Checks the tag looks like `v1.2.3` and matches the version in every file (`node tools/version.mjs check v1.2.3`).
2. Runs the same checks as CI: types, tests, the website and desktop builds, the Rust tests and the helper build ([`.github/workflows/checks.yml`](../.github/workflows/checks.yml)). They run as jobs side by side, and alongside the Windows build in step 3; nothing is published until both pass.
3. On Windows, builds the helper, runs its self-test, bundles it into the app and builds the installer with the server address from `RIG_API_URL`, then wraps the installer in Rig Setup, the window people install and uninstall with ([`apps/setup`](../apps/setup/README.md)). It installs and uninstalls with that window and with the plain `/S` flag to check both work. CI's `windows` job uses the same steps ([`.github/actions/windows-installer`](../.github/actions/windows-installer/action.yml)).
4. Publishes the release `Rig 0.2.0` with `Rig-Setup-0.2.0-x64.exe` (Rig Setup) and `SHA256SUMS.txt`. The updater signature isn't on the release: it belongs to the plain installer inside Rig Setup, which only the `update` job sends. The notes start with how to install, then list the merged pull requests, sorted by label ([`.github/release.yml`](../.github/release.yml): `feature` or `enhancement` under New, `bug` or `fix` under Fixes, `skip-changelog` left out).
5. Sends a full release to installed copies (see Updates).

The app shows its version in Settings, About, along with the server it signs in to. The website shows it at the bottom of the install page. Both come from the root `package.json` at build time.

## Updates

Installed copies check for a newer release quietly, a few seconds after Rig opens and every six hours. When one is ready, a small notice shows in the corner with Update and Not now, and Settings, Updates shows the version and an "Update to X" button (also "Check for updates"). Nothing installs until the person picks Update; then Rig closes, the plain installer updates the app and the background recorder with no window of its own (`installMode: "quiet"`; Windows still asks once), and Rig opens again (`apps/desktop/src/update.ts`, `packages/ui/src/pages/settings/UpdatesSection.tsx`). They ask the Rig server (`/api/updates`), which serves installers from an R2 bucket called `rig-updates`, because files on a private repo's releases can't be downloaded without access. The Deploy workflow creates the bucket; the Release workflow's `update` job uploads each full release's plain installer and signature (the `rig-update` artifact) to it and deletes the installers of all but the latest three ([`tools/publish-update.mjs`](../tools/publish-update.mjs)). Pre-releases stay on GitHub only.

Each update is signed with the updater key, and the app refuses one signed with any other key. Copies run from the code (`pnpm desktop`) never update themselves.

### Setting up the updater key (once)

1. Make the key pair, anywhere you have the repo and pnpm:
   ```
   pnpm --filter @rig/desktop tauri signer generate -w ~/.tauri/rig-updater.key
   ```
   A password is optional.
2. Copy the public half into the repo and merge it into `main`: `cp ~/.tauri/rig-updater.key.pub apps/desktop/src-tauri/updater.pub`.
3. Add the private half as the repository secret `TAURI_SIGNING_PRIVATE_KEY` (the whole contents of `~/.tauri/rig-updater.key`), and the password, if you set one, as `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
4. Keep a copy of the key file and its password somewhere safe, like a password manager. Without them, no new update can reach installed copies, and everyone has to reinstall by hand.

Until both halves are there, releases still publish to GitHub, but the installer has no updater and the `update` job says so.

The `CLOUDFLARE_API_TOKEN` secret needs Workers R2 Storage: Edit for the bucket. Storage stays far under R2's free 10 GB, and downloads cost nothing.

## QA builds

Every merge to `main` that changes more than docs builds a QA build, a test installer of what's on `main` now (`.github/workflows/ci.yml`, the `windows` and `qa` jobs; the build itself is `windows.yml`). A merge that lands while one is building stops it and builds the newer `main` instead, so a batch of merges makes one build.

- **Version:** the next patch with the run's number, like `0.3.10-qa.57` after `0.3.9` (`node tools/version.mjs qa 57`). Nothing is committed. A release of `0.3.10` later counts as newer than every `0.3.10-qa` build.
- **Getting one:** open the run in Actions, CI and download **rig-qa** under Artifacts. The run's summary says the same. Artifacts are kept for 14 days.
- **Updates:** a QA build asks `/api/updates/qa`, which serves the `qa/` folder of the `rig-updates` bucket. The `qa` job uploads each QA build there once the checks pass and keeps the latest three. Stable copies ask `/api/updates`, which never reads `qa/`, so they are never offered a QA build.
- **On a PC:** installing a QA build replaces the Rig on that PC, and it then updates only to newer QA builds. To go back to stable, install the latest release over it.

QA builds use the same `TAURI_SIGNING_PRIVATE_KEY`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets and `RIG_API_URL` variable as releases. Without the updater key the installer still builds, but QA copies don't update. The server serves `/api/updates/qa` only once it is deployed with this change.

## The installer isn't signed yet

Windows shows "Windows protected your PC" for an installer without a code-signing certificate. The release notes tell people to choose More info, then Run anyway.

The website's home page is the install page. Its Download button points at Rig Setup on this version's release, then asks GitHub for the latest full release and switches to that one, so the button keeps working when the site and a release go out at different times (`apps/web/src/download.ts`). Pre-releases are never offered there.

## Later

- Code signing: buy a code-signing certificate (or use Azure Trusted Signing), add it as a secret and sign the installer in the Windows job, so the warning goes away.
