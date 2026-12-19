# Releasing

Installers are built by `.github/workflows/release.yml` on GitHub's runners: the Windows installer on Windows, the macOS dmg on an Apple silicon Mac. A pushed tag makes a **draft** release with both files and the release notes. Nothing is public until you publish the draft, and the app's update check only sees published releases.

## Make a release

1. **Bump the version** on a branch and merge it like any change:
   ```sh
   npm version 0.7.0 --no-git-tag-version   # changes package.json and package-lock.json
   ```
   In the same change, write the release notes for users in `docs/release-notes/v0.7.0.md`. The draft uses that file; without it, GitHub's generated list of PR titles is used.
2. **Tag the merged commit** on `main` and push the tag:
   ```sh
   git fetch origin
   git tag v0.7.0 origin/main
   git push origin v0.7.0
   ```
   The tag must be `v` + the `version` in package.json at that commit. If it is not, the workflow's first job fails and nothing is built. Delete a wrong tag with `git push origin :refs/tags/v0.7.0` and `git tag -d v0.7.0`.
3. **Wait for the Release workflow** (Actions → Release, about 15 minutes). It builds both installers and attaches them to a draft release named after the tag.
4. **Check the draft** on the Releases page: both files are there (`OhMyAgentIDE-Setup-0.7.0.exe`, `OhMyAgentIDE-0.7.0-arm64.dmg`), install at least one, and check the notes (known issues, what was not tried on a Mac).
5. **Publish** the draft. Running apps see it within six hours (or at their next launch).
6. **Pin the voice engine**, only when `scripts/whisper-prebuilt.json` does not name this whisper.cpp tag yet (the first release with it, or after the tag in `scripts/build-whisper.mjs` changed): run `node scripts/build-whisper.mjs --pin v0.7.0` and merge the changed file like any change. It writes the sha256 of the release's `whisper-*.tar.gz` files, which the workflow printed in its "Pack the voice engine" step; from then on `npm run dist*` downloads the engine. Run it again after a re-run of the workflow replaced the files of a pinned release: a rebuilt file has another hash, and local builds fall back to building from source until the pin matches.

Re-running the workflow for the same tag replaces the files on the draft and keeps its notes.

### Dry run

Actions → Release → Run workflow builds both installers and keeps them as workflow artifacts (`installer-win`, `installer-mac`, 14 days) without making a release. It uses the signing secrets when they exist, so a dry run is also how to try new secrets before a tag.

### Local fallback

If Actions is not available, build on your own machine and attach the files to a draft for the pushed tag:

```sh
npm run dist:win            # or dist:mac on a Mac
npm run release             # scripts/release.mjs: a draft for v<version>, or adds to the draft if it exists
```

Run it on a Windows PC and again on a Mac to get both files onto one draft.

Voice input needs whisper.cpp's server in `vendor/whisper/`. `npm run dist*` gets it first when it is not there for the pinned tag (`node scripts/build-whisper.mjs --if-missing`): it downloads the engine a release was built with, when `scripts/whisper-prebuilt.json` pins one for this whisper.cpp tag and this system (Windows x64, Apple silicon), and checks its sha256; otherwise, or when the download is not usable, it builds from source (cmake and a C++ compiler, under a minute on a desktop CPU; the script says which tool is missing). `OMA_WHISPER_PREBUILT` names another address that holds the same files. On Windows set `VULKAN_SDK` before that build for the GPU backend; without it the engine runs on the CPU only. Packaging fails when the engine is missing (`scripts/after-pack.mjs`), so no installer ships without it.

A local build is signed only if the signing variables below are set in your shell (`WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` on Windows; `CSC_LINK`, `CSC_KEY_PASSWORD` and the `APPLE_*` notarization variables on a Mac). On a Mac without them, run `npm run dist:mac -- -c.mac.identity=- -c.mac.hardenedRuntime=false` so the app gets the same ad-hoc signature CI gives it.

## What is built

| | Windows | macOS |
|---|---|---|
| Runner | `windows-latest` | `macos-latest` (Apple silicon) |
| File | `OhMyAgentIDE-Setup-<version>.exe` (NSIS) | `OhMyAgentIDE-<version>-arm64.dmg` |
| Without secrets | Unsigned. SmartScreen shows "Windows protected your PC" → More info → Run anyway. | Ad-hoc signed, not notarized. macOS blocks the first launch: System Settings → Privacy & Security → Open Anyway, or `xattr -dr com.apple.quarantine "/Applications/Oh My Agent IDE.app"`. |
| With secrets | Signed with your certificate. | Signed with your Developer ID and notarized. |

The voice engine (whisper.cpp's `whisper-server`, pinned in `scripts/build-whisper.mjs`) is built from source in the same job and shipped as `resources/whisper`: Metal on the Mac, Vulkan with a CPU fallback on Windows. The same files go on the release as `whisper-<tag>-<system>.tar.gz`, for local builds to download. Its speech model is not in the installer; the app downloads it (about 0.6 GB) the first time voice input is used.

Intel Macs are not covered: the agent SDK installs its binary for the build machine's architecture only, so an x64 dmg needs its own Intel runner.

## In-app updates

The app finds a release once it is **published** (drafts and pre-releases are ignored), 20 seconds after launch and every six hours (decision 212).

- **Windows:** the release must carry `latest.yml` and `OhMyAgentIDE-Setup-<version>.exe.blockmap` beside the installer; the workflow and `scripts/release.mjs` attach both. The app downloads the installer in the background, checks it against the sha512 and size in `latest.yml`, and installs it silently when the app quits, or at once from Settings → About → Updates when no Worker, queued task or Dispatcher turn is under way. An unsigned installer updates the same way: with no `publisherName` in the app's `app-update.yml` there is no publisher check. Once builds are signed, every later release must be signed by the same publisher, or installed apps refuse it. A per-machine ("all users") install asks for administrator rights once per update.
- **macOS:** Squirrel.Mac installs only into a signed app, so until the Developer ID secrets exist the app links to the release page instead. Turning it on needs the signing secrets, a `zip` target beside the dmg (it writes `latest-mac.yml`) and those files attached to the release.
- **A release without `latest.yml`** (0.6.2 and older): Windows falls back to the link.

To try an update without publishing anything, build test installers under another identity, so neither the installed app nor its profile is touched:

```sh
npx electron-builder --win --publish never -c.appId=dev.ohmyagent.ide.updtest -c.productName="OMA Update Test"   -c.extraMetadata.name=oma-update-test -c.extraMetadata.productName="OMA Update Test"   -c.extraMetadata.version=0.9.0 -c.directories.output=release-test/v0.9.0
```

- Build a newer one the same way, install the older one silently (`/S`, from PowerShell: Git Bash turns `/S` into a path), serve the newer folder over http on 127.0.0.1, and start the installed test app with `OMA_UPDATE_FEED=http://127.0.0.1:<port>/` and `OMA_DATA_DIR=<an empty folder>`.
- `extraMetadata.productName` matters: without it the test app's own profile is the real app's. The installer's restart after "Restart to update" starts the app without your environment, so put a `settings.json` whose `home` is a test folder into `%APPDATA%\OMA Update Test` first.
- Afterwards run `Uninstall OMA Update Test.exe /S`, and delete `%APPDATA%\OMA Update Test` and `%LOCALAPPDATA%\oma-update-test-updater`.

`OMA_UPDATE_FEED` is honoured only for an address on this computer.

## Updates from main (Windows)

With Settings → About → Updates → Source set to **main** (T-0491), an installed Windows build skips the releases and builds main itself.

- **Source:** main by default where the app's own repository is registered in the app (T-0519), releases elsewhere. Picking a source in Settings keeps it from then on.
- **From the Dispatcher:** `update_app` posts a card; only the user's own press on it starts the update below, never an answer on their behalf. With Workers running, the card offers to update after they finish. `app_build_status` names it when a rebuild is needed.

- **Check:** 20 seconds after launch and every six hours, one anonymous GitHub compare of the installed commit with main gives "main · N commits". A build that was not made this way (no commit recorded, such as 1.0.0) shows main's commit instead of a count.
- **Update:** builds in `<home>/self-build/src`, a clone of the app's own, never your checkout:
  1. fetch and reset to `origin/main`;
  2. `npm ci`, only when `package-lock.json` changed;
  3. `npm run dist:win` with `-c.extraMetadata.version=<major>.<minor>.<commit count>` and the commit;
  4. a check of `latest.yml`.
  
  The output is in `<home>/self-build/build.log`. The updater then reads that build from 127.0.0.1 (sha512 checked). It installs silently and starts the new version as soon as no Worker, queued task or Dispatcher turn is under way.
- **Needs:** git, Node and npm on PATH and the network (the first build downloads the packages and Electron). The C++ build tools are needed only if node-pty has to be rebuilt.
- **Rollback:**
  - A failed build or download leaves the installed version running; the row shows the failed step and opens the log.
  - To go back from a bad build, run the previous installer kept in `<home>/self-build/installers/` (the newest two are kept). The updater never downgrades by itself.
- **Installer run by hand:** after its "app is running" prompt, the installer starts `OhMyAgentIDE.exe --quit-for-update`. The running app quits as if you had quit it (Workers and sessions stopped, state written), and the installer waits up to a minute before it falls back to closing it (`build/installer.nsh`).

## Signing secrets

Add each one under the repository's Settings → Secrets and variables → Actions → New repository secret, or with `gh`:

```sh
gh secret set WIN_CSC_LINK < cert.pfx.b64       # from a file
gh secret set WIN_CSC_KEY_PASSWORD              # prompts for the value
```

Each platform is signed only when its certificate secret exists. A missing secret is not an error; that platform is built unsigned. Secrets are not given to workflows run from forks.

| Secret | Platform | What it holds |
|---|---|---|
| `WIN_CSC_LINK` | Windows | The code signing certificate with its private key (.pfx), base64 encoded. |
| `WIN_CSC_KEY_PASSWORD` | Windows | The .pfx password. |
| `MAC_CSC_LINK` | macOS | The "Developer ID Application" certificate with its private key (.p12), base64 encoded. |
| `MAC_CSC_KEY_PASSWORD` | macOS | The .p12 password. |
| `APPLE_TEAM_ID` | macOS | Your 10-character Apple Team ID. |
| `APPLE_ID` | macOS notarization, option A | The Apple Account email of the developer account. |
| `APPLE_APP_SPECIFIC_PASSWORD` | macOS notarization, option A | An app-specific password for that Apple Account. |
| `APPLE_API_KEY` | macOS notarization, option B | An App Store Connect API key (.p8), base64 encoded. |
| `APPLE_API_KEY_ID` | macOS notarization, option B | That key's Key ID. |
| `APPLE_API_ISSUER` | macOS notarization, option B | The Issuer ID shown above the keys list. |

Set option A or option B for notarization, not both (A is used when both are complete). Without either, a signed dmg is built but not notarized, and the workflow log has a warning.

To base64 encode a file:

```powershell
# Windows PowerShell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx")) | Out-File -Encoding ascii cert.pfx.b64
```
```sh
# macOS / Linux / Git Bash
base64 < cert.pfx | tr -d '\n' > cert.pfx.b64
```

Delete the .b64 files, and keep the .pfx, .p12 and .p8 files somewhere safe outside the repository.

### Windows certificate

1. **Buy a code signing certificate** (OV, for an individual or a company) from a certificate authority such as Sectigo, DigiCert, SSL.com or Certum. Expect identity checks that take days.
2. **The catch: a .pfx file may not be on offer.** Since June 2023 certificate authorities must keep code signing keys on hardware (a USB token or their cloud HSM), so a newly bought certificate usually cannot be exported as a .pfx. The `WIN_CSC_LINK` hook works for a certificate you hold as a .pfx. For a token or cloud signing account (SSL.com eSigner, DigiCert KeyLocker, Azure Artifact Signing and the like), the signing step in `release.yml` must change to that service's tool; ask for that as a separate change once you have chosen one.
3. **If you do have a .pfx:** base64 encode it into `WIN_CSC_LINK` and put its password into `WIN_CSC_KEY_PASSWORD`.
4. **SmartScreen:** a signed installer still shows the warning until the certificate earns reputation through downloads. Signing makes the publisher name show and the warning go away over time; it does not remove it on the first day.

### macOS Developer ID and notarization

1. **Join the Apple Developer Program** (developer.apple.com/programs, paid yearly) as an individual or organization. Only the account holder can create Developer ID certificates.
2. **Team ID:** developer.apple.com/account → Membership details → Team ID. Put it in `APPLE_TEAM_ID`.
3. **Developer ID Application certificate (.p12).**
   - *On a Mac:* Xcode → Settings → Accounts → your team → Manage Certificates → + → Developer ID Application. Then Keychain Access → login → My Certificates → right-click "Developer ID Application: …" → Export → .p12 with a password.
   - *Without a Mac* (OpenSSL, for example in Git Bash):
     ```sh
     openssl genrsa -out devid.key 2048
     openssl req -new -key devid.key -out devid.csr -subj "/emailAddress=YOU@EXAMPLE.COM/CN=YOUR NAME/C=KR"
     ```
     Upload `devid.csr` at developer.apple.com/account/resources/certificates → + → Developer ID Application (G2 Sub-CA), download the `.cer`, then:
     ```sh
     openssl x509 -inform der -in developerID_application.cer -out devid.pem
     openssl pkcs12 -export -inkey devid.key -in devid.pem -out devid.p12 \
       -certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1
     ```
     (The older encryption options keep macOS's `security import` able to read the file.)
   - Base64 encode the .p12 into `MAC_CSC_LINK` and put its password into `MAC_CSC_KEY_PASSWORD`.
4. **Notarization, option A (app-specific password):** account.apple.com → Sign-In and Security → App-Specific Passwords → generate one. Put the Apple Account email in `APPLE_ID` and the generated password in `APPLE_APP_SPECIFIC_PASSWORD`.
5. **Notarization, option B (API key):** appstoreconnect.apple.com → Users and Access → Integrations → App Store Connect API → Team Keys → generate a key with the Developer role. Download the .p8 (possible only once), base64 encode it into `APPLE_API_KEY`, and put the Key ID into `APPLE_API_KEY_ID` and the Issuer ID into `APPLE_API_ISSUER`.

**Not yet tried:** no build has been signed or notarized so far. A signed build turns on the hardened runtime, and the agent SDK's bundled binary may need extra entitlements under it. Run a dry run after adding the secrets and start the dmg on a Mac before publishing the first signed release.
