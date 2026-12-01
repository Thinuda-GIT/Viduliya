# Viduli (විදුලි)

A free, local-first desktop app that shows Sri Lankan households how much electricity each
device uses, what it was used for, and what it cost in rupees at the current PUCSL domestic
tariff. No accounts, no cloud, no telemetry: your data stays on your computer.

Works in English, Sinhala (සිංහල) and Tamil (தமிழ்).

---

## Install (Windows 10 and 11)

1. Download `Viduli_<version>_x64-setup.exe` from the [Releases](../../releases) page.
2. Run it. It installs for your user only, so no administrator password is needed.
   If WebView2 isn't on the PC (some Windows 10 machines), the installer downloads it, so stay online.
3. Viduli opens a short setup: your tariff, this PC, and the appliances in your home.

Release builds are code-signed. If a build is ever unsigned, Windows shows **"Windows protected
your PC"**: click **More info → Run anyway**. Only do this for files from this project's
Releases page.

**Offline PCs:** the standard installer fetches WebView2 if it's missing. For a PC with no internet,
build with `"webviewInstallMode": { "type": "offlineInstaller" }` in `src-tauri/tauri.conf.json`
(about 130 MB larger).

**Updates:** Viduli checks at launch and once a day and shows "Update available" with the
release notes. Nothing installs until you click.

**Uninstall:** Settings → Apps → Viduli → Uninstall. The uninstaller asks whether to delete your
data too; leave the box unticked to keep it.

## Measured vs. Estimated

Every number carries a label.

- **Measured:** this computer **on battery** (Windows reports the battery's discharge rate),
  and your **electricity meter** readings.
- **Estimated:** this computer **on AC power** (worked out from processor load; calibrate it
  once on battery in Settings → This PC), and every other appliance (rated watts × time).
  Software cannot see a fan, fridge or kettle.
- **Calculated:** rupees, from the PUCSL tariff.

Your total will differ from the meter. Enter meter readings (Insights → Tracked vs. metered) to
see the untracked gap; once readings cover the billing cycle, the projected bill uses them.
Details: [docs/ACCURACY.md](docs/ACCURACY.md).

## How rates are kept current

Rates live in [`tariffs/lk-tariffs.json`](tariffs/lk-tariffs.json), bundled with the app. Each
tariff version is kept by effective date, and each session is priced with the version in force
at the time. Installed apps download the latest copy of that file from this repository once a
day, check it, and show "Rates updated, effective <date>" when it changes. Maintainers: see
[docs/TARIFF-UPDATE.md](docs/TARIFF-UPDATE.md).

Current data: PUCSL decision effective **11 May 2026**, unchanged for Q3 and Q4 2026.
Compare with one real CEB/EDL or LECO bill before relying on it.

## Your data

Stored in `%APPDATA%\lk.viduli.app\viduli.db` (one SQLite file).

- **Back up:** Settings → Your data → Back up (one `.json` file with everything).
- **Restore:** Settings → Your data → Restore… (replaces what's there; asks first).
- **Spreadsheet:** Settings → Your data → Export sessions (CSV), with kWh, cost and the
  tariff version used for each row.

---

## Developers

Prerequisites: Node.js LTS, Rust stable (`rustup`), and on Windows the Visual Studio C++ Build
Tools ("Desktop development with C++") and WebView2 (preinstalled on Windows 11).

```powershell
npm install
```

```powershell
npm run tauri dev
```

```powershell
npm test
```

```powershell
cargo test --manifest-path src-tauri/Cargo.toml
```

```powershell
npm run tauri build
```

`npm run dev` alone serves the UI in a browser at <http://localhost:1420>; settings and data fall
back to `localStorage` and power readings are unavailable. Local builds are unsigned and have
online rate checks and app updates turned off (they don't know the repository).

### Releasing

1. Add these repository secrets (Settings → Secrets and variables → Actions):
   - `TAURI_SIGNING_PRIVATE_KEY`: the contents of the updater private key
     (generated with `npx tauri signer generate`; never commit it).
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password.
   - Code signing, one of:
     - **Azure Trusted Signing:** `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`,
       `TRUSTED_SIGNING_ENDPOINT`, `TRUSTED_SIGNING_ACCOUNT`, `TRUSTED_SIGNING_PROFILE`.
     - **A `.pfx` certificate:** `WINDOWS_CERTIFICATE` (base64 of the file) and
       `WINDOWS_CERTIFICATE_PASSWORD`.
2. Bump the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` and
   `src/app/constants.ts`, and add a CHANGELOG entry.
3. Tag and push: `git tag v0.9.0` then `git push --tags`.

The [release workflow](.github/workflows/release.yml) runs every test, builds the signed NSIS
and MSI installers and `latest.json`, and puts them in a **draft** release. Publish the draft
to make the update available. [scripts/sign.ps1](scripts/sign.ps1) does the signing.

### Layout

```
src/core/tariff/   tariff engine (pure functions), schema, attribution, remote vetting, tests
src/core/energy/   energy integration, projections, schedules, quick add, insights, tests
src/core/backup.ts backup format and CSV
src/components/    glass UI kit
src/features/      screens
src/app/           state, data hooks, native bridge, services (updates, files)
src/db/            repository (SQLite + in-memory), tests on real migrations
src-tauri/         Rust: window, tray, power sampler (battery, estimate, foreground, minutes)
tariffs/           lk-tariffs.json
docs/              ACCURACY.md, TARIFF-UPDATE.md
```

The product name is a working title, defined once in `src/app/constants.ts` (plus
`productName` in `src-tauri/tauri.conf.json`).

## Licence

MIT. See [LICENSE](LICENSE).
