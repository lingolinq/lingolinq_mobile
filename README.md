# LingoLinq Mobile (Capacitor 8)

Native Android/iOS shell for the LingoLinq AAC web app. This repo wraps packaged Ember assets in Capacitor 8 and talks to a LingoLinq Rails API (local or production).

The shell moved from Capacitor 7 to Capacitor 8 in October 2026 because [Google Play requires](https://support.google.com/googleplay/android-developer/answer/11926878) new apps and app updates to target Android 16 (API level 36), and Capacitor 7 can only target API 35. See the [Capacitor 8 upgrade guide](https://capacitorjs.com/docs/updating/8-0) and Capacitor's [target SDK page](https://capacitorjs.com/docs/android/setting-target-sdk).

**App ID:** `com.lingolinq.app`  
**License:** AGPL-3.0-or-later

## How this relates to the LingoLinq monorepo

These are **sibling checkouts**, not a nested package:

```text
repos/
  LingoLinq/            # Rails + Ember (source of truth for app JS/CSS + API)
  lingolinq_mobile/     # this repo — Capacitor shell that loads packaged Ember
```

| Change lives in… | Examples |
|------------------|----------|
| **LingoLinq** | Ember UI, speak mode, API clients, `capacitor_bridge.js`, Rails endpoints |
| **lingolinq_mobile** | Capacitor config, native plugins, Android/iOS projects, packaging/`www` bootstrap |

Default packaging looks for the monorepo at `../LingoLinq`. Override if your layout differs:

```bash
export LINGOLINQ_ROOT=/path/to/LingoLinq
```

Deeper kickoff notes and bridge inventory live in the monorepo:

- `LingoLinq/docs/native-apps/capacitor-7-kickoff.md`
- `LingoLinq/docs/native-apps/native-bridge-inventory.md`

Monorepo adapter worth knowing about:

- `LingoLinq/app/frontend/app/utils/capacitor_bridge.js` — Capacitor bootstrap + IAP gate
- Wired from `capabilities.js` / `subscription.js` on a Capacitor feature branch (e.g. `feat/melissa-capacitor-7-kickoff`)

## Prerequisites

| Need | Notes |
|------|--------|
| Node **22+** | Required by Capacitor 8; matches LingoLinq's `.nvmrc` |
| Sibling `LingoLinq` checkout | For local images/locales and optional local asset builds |
| JDK **21+** | Capacitor 8 requires 21 or higher; Android Studio's bundled runtime works |
| Android SDK platform **36** | Android Studio Otter 2025.2.1+ |
| macOS + Xcode **26+** | **Required to build iOS** (cannot compile iOS from Linux/WSL) |
| CocoaPods | iOS deps (`pod install` via `npx cap sync ios`) |

```bash
export JAVA_HOME="$HOME/.local/jdk/jdk-21.0.12+8"   # adjust
export ANDROID_HOME="$HOME/Android/Sdk"            # or Windows SDK under /mnt/c/...
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
```

```bash
cd /path/to/lingolinq_mobile
npm install
```

## Typical day: develop with local LingoLinq

Goal: native app uses **your** Rails on port **5000** (same DB as the webapp), not `app.lingolinq.com`.

### 1. Run LingoLinq locally

In the monorepo, start Rails the way you usually do for web (`bin/fresh_start`, Foreman, etc.) so API is at:

`http://localhost:5000`

Ember on `:8184` is optional for native work; the Capacitor WebView loads packaged assets from `www/`, not the Ember dev server.

### 2. Package + sync the shell (local API)

```bash
cd /path/to/lingolinq_mobile

# Android (WSL / Linux / macOS)
npm run sync:android:local

# iOS (macOS only)
npm run sync:ios:local
```

What that does:

1. Downloads a complete Ember bundle (`PACKAGE_SOURCE=prod` by default for `:local` scripts — local Sprockets trees often omit vendor / `ember-inflector`).
2. Sets `www/init.js` → `capabilities.api_host = "http://localhost:5000"`.
3. Fetches `domain_settings` from that API host when reachable.
4. Runs `npx cap sync` so `android/` / `ios/` pick up `www/`.

A clean checkout already has `api_host: "https://app.lingolinq.com"` in `www/init.js` and `"host": "app.lingolinq.com"` in `www/domain_settings.js`. The local scripts above rewrite those for a local Rails server, and `cap sync` copies them into the native projects. Confirm after that sync, before installing:

```bash
grep api_host www/init.js
# expect: api_host: "http://localhost:5000"
```

### 3. Reach host Rails from the device/emulator

Inside the app, `localhost` is the **phone/emulator**, not your laptop. Forward the port:

```bash
adb reverse tcp:5000 tcp:5000
```

Re-run `adb reverse` after reconnecting a device or restarting the emulator.

| Situation | `LINGOLINQ_API_HOST` | Notes |
|-----------|----------------------|--------|
| Recommended (adb reverse) | `http://localhost:5000` | What `*:local` scripts use |
| Android emulator, no reverse | `http://10.0.2.2:5000` | Bind Rails on `0.0.0.0:5000` |
| Physical device on Wi‑Fi | `http://<lan-ip>:5000` | Bind Rails on `0.0.0.0:5000`. Debug cleartext covers localhost, 127.0.0.1, and 10.0.2.2 only |

```bash
LINGOLINQ_API_HOST=http://10.0.2.2:5000 PACKAGE_SOURCE=prod npm run package
npx cap sync android
```

### 4. Build / run

Package before a device or store build. `npm run package` copies the local LingoLinq assets and refuses a bundle that has no `resolve_feature_flags` (LingoLinq-AAC #1347). That function is what stops a signed-in user's flags being forced on. The compiled flag list stays in the bundle so a logged-out screen still has Basic Access, including offline. `./gradlew` and `npx cap run` alone do not run this check.

With no host set, `npm run package`, `npm run run:android`, and `npm run sync:ios` point the app at the production API. For a local Rails server pass `LINGOLINQ_API_HOST=http://localhost:5000`. On the Android emulator without `adb reverse`, use `http://10.0.2.2:5000`.

`package:local` and `sync:*:local` download the production bundle. Packaging that bundle fails until #1347 is in it.

**Android**

```bash
LINGOLINQ_API_HOST=http://localhost:5000 npm run package
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk

# or package, then install (set LINGOLINQ_API_HOST the same way)
LINGOLINQ_API_HOST=http://localhost:5000 npm run run:android
```

**iOS (Mac only)**

```bash
LINGOLINQ_API_HOST=http://localhost:5000 npm run sync:ios
npx cap open ios
# Build/run a simulator or device from Xcode
```

### 5. When you change Ember / Capacitor bridge code in LingoLinq

Packaged `www/app.js` is a **snapshot**. After meaningful frontend changes:

1. Land/build the change in `LingoLinq` with a full asset build (`ember build --environment production`, then Rails `assets:precompile`).
2. Re-run `LINGOLINQ_API_HOST=http://localhost:5000 npm run package`, then `npx cap sync` for the platform. Do not use `PACKAGE_SOURCE=prod` until that bundle contains `resolve_feature_flags`.
3. Rebuild/reinstall the native app.

Bootstrap-only files you edit in **this** repo (`www/init.js`, `www/tts_bridge.js`, `www/index.html`) still need `npx cap sync …` after changes.

Shell-only changes (plugins, `capacitor.config.js`, AndroidManifest) → sync + native rebuild; no monorepo package required unless `www/` also changed.

## Production-pointing package

A clean checkout already calls production (`https://app.lingolinq.com`). `npm run package` and the non-`:local` sync scripts keep that host. Use them when the installed app should call production:

```bash
npm run sync:android    # api_host → https://app.lingolinq.com
# or
npm run sync:ios
```

Do **not** use this while iterating against a local DB. `package:local` and `sync:*:local` rewrite the host to `http://localhost:5000`. After that, `npm test` fails the local-host check until those files are restored. `assembleRelease` fails the same way when the Android asset copies still name a local host, and an Xcode Release build or any Archive of the App target fails when the iOS copies do (`ios/App/check_release_hosts.sh`). A Debug build that is not an Archive runs neither check.

## Packaging reference

| Script | API host | Ember assets |
|--------|----------|--------------|
| `npm run package:local` | `http://localhost:5000` | prod download (`PACKAGE_SOURCE=prod`) |
| `npm run package` | `https://app.lingolinq.com` | local `public/assets` unless `PACKAGE_SOURCE=prod` |
| `npm run sync:android:local` | local | `package:local` + `cap sync android` |
| `npm run sync:ios:local` | local | `package:local` + `cap sync ios` |

| Env var | Purpose | Default |
|---------|---------|---------|
| `LINGOLINQ_ROOT` | Path to monorepo | `../LingoLinq` |
| `LINGOLINQ_API_HOST` | Written into `www/init.js` as `api_host` | `https://app.lingolinq.com` |
| `PACKAGE_SOURCE` | `local` or `prod` Ember bundle | `local` (`prod` for `package:local`) |
| `PACKAGE_PROD_HOST` | Host used when downloading prod assets | `https://app.lingolinq.com` |

`bin/package_from_lingolinq` refuses incomplete local bundles (missing `ember-inflector` AMD modules). Fix with a full Rails asset precompile, or `PACKAGE_SOURCE=prod`.

Gitignored build outputs (regenerated by package/sync): `www/app.js`, `www/css/app.css`, locales/fonts/images copies.

## Layout

| Path | Role |
|------|------|
| `www/` | Web assets Capacitor loads at runtime |
| `www/init.js` | Sets `installed_app` + `api_host` before Ember boots |
| `www/tts_bridge.js` | Native TTS shim for Android and iOS. Android System WebView has no working `speechSynthesis`; iOS uses the same bridge so spoken buttons can play with the mute switch on |
| `www/sqlite_bridge.js` | Cordova-shaped `window.sqlitePlugin` over `@capacitor-community/sqlite` (before `app.js`) |
| `www/filesystem_bridge.js` | Cordova-shaped `window.file_storage` over `@capacitor/filesystem` (before `app.js`) |
| `www/domain_settings.js` | Branding/settings snapshot from API |
| `bin/package_from_lingolinq` | Pulls Ember assets from LingoLinq or prod; rewrites `api_host` |
| `capacitor.config.js` | App id, `CapacitorHttp`, allowNavigation, SQLite location and encryption flags |
| `android/` | Android Studio / Gradle project |
| `ios/` | Xcode project (build on macOS) |

## Offline board speak (MVP)

After plugins + bridges are synced, a logged-in user should sync once online, then open/speak their home board offline with local symbols.

1. `npm run sync:android:local` (or prod sync) and confirm bridges are present:
   ```bash
   grep -E 'sqlite_bridge|filesystem_bridge' www/index.html
   grep api_host www/init.js
   ```
2. Install/run the debug APK. With local API: `adb reverse tcp:5000 tcp:5000`.
3. Fresh install → login → wait for sync (`settings.lastSync` / sync UI).
4. Logcat / remote WebView console: expect `Capacitor sqlitePlugin shim ready` and **not** `should be using sqlite but using indexeddb instead`.
5. Confirm media cache: board images written under app Data (`image/…` via Filesystem).
6. Airplane mode → force-stop app → cold start → open home board → speak; symbols and button actions work from local URLs (`Capacitor.convertFileSrc`).
7. Go online again → sync does not wipe the local set.

**Note:** Shell bridges apply even when `PACKAGE_SOURCE=prod` (prod `app.js` alone has no Capacitor shims). Monorepo `capacitor_*_shim.js` covers local Ember packages that include those modules.

## WSL + Android Studio on Windows

If Studio opens a Windows copy (e.g. `C:\Users\…\AndroidStudioProjects\lingolinq_mobile`), package/sync in WSL first, then refresh that mirror’s `www/` and `android/app/src/main/assets/` (and keep Windows `node_modules` via `npm ci` there). Opening the raw `\\wsl$\…` tree from Studio is fragile; prefer a synced NTFS project.

## Gotchas

- **Prod API in a "dev" APK.** `api_host` is baked at package time. A clean checkout is `https://app.lingolinq.com`. After any sync, `grep api_host www/init.js`. `npm test` fails if `api_host`, the `domain_settings` host, or `allowNavigation` names `localhost`, `127.0.0.1`, or `10.0.2.2`. A local sync writes those hosts, so restore the files before `npm test` or a release build. `assembleRelease` runs the same check on the Android asset copies, and the App target's "Check release hosts" build phase on the iOS copies for a Release build or any Archive. Plain HTTP to those three hosts is allowed only in the debug network security config (`android/app/src/debug/res/xml/network_security_config.xml`).
- **Incomplete local assets** — ~9MB `application-*.js` can still miss vendor; symptom: `Could not find module ember-inflector`. Use `PACKAGE_SOURCE=prod` or a full precompile.
- **CORS / "Can't Reach LingoLinq Cloud"**. Keep `CapacitorHttp.enabled: true` in `capacitor.config.js`. Dev Rails CORS allows `localhost` and `capacitor://localhost`. `npm run sync:android` and `npm run sync:ios` leave `localhost`, `127.0.0.1`, and `10.0.2.2` out of `allowNavigation`. The `:local` sync scripts set `CAP_DEV_NAV=1`, which adds those hosts for a dev WebView only.
- **TTS silence on Android** — System WebView does not implement working `speechSynthesis`; kickoff uses `@capacitor-community/text-to-speech` + `tts_bridge.js`. iOS spoken buttons use that same bridge. A `patch-package` patch makes the iOS plugin honor `category: 'playback'` on the app audio session, so speech stays audible with the Ring/Silent switch on. `npm ci` applies it.
- **Silent downloads on iOS.** The page's GET requests go through Capacitor's `WebViewAssetHandler`. WebKit gives them no time limit (measured on macOS, not on a device), so when a connection died without a sign the native download went on after the page had given up, and a board could stay stuck for up to 10 minutes. A `patch-package` patch for `@capacitor/ios` ends a request after 120 seconds with no data; a slow one that keeps receiving is not cut off. Writes (POST, PUT, DELETE) use another path and are not affected. The patch is tied to the package version: remake it after an upgrade. `npm test` fails if the patch is missing or not applied.
- **iOS mute-switch check** — The Simulator has no Ring/Silent switch, and its speech recognition is not representative. On a physical iPhone or iPad: hear a spoken button with the switch off and on; with music playing, confirm it ducks and then returns to full volume; if a Bluetooth output is connected, confirm the word comes from that device. Then use speak-to-type on create-board and in focus words (the prompt appears, and the words land in the field), including right after a spoken button. Recorded button sounds use an HTML `audio` element, not this plugin, so note whether those stay silent with the switch on.
- **IndexedDB-only is not AAC-ready** — without `sqlite_bridge.js` + `filesystem_bridge.js`, boards may cache weakly but symbols/sounds will not survive offline speak. Always keep those scripts before `app.js`.
- **iOS from WSL** — `ios/` is in the repo, but you must sync/build on a Mac with Xcode.

## Kickoff checklist

- [x] Capacitor 7 + Android/iOS platforms (moved to Capacitor 8, October 2026)
- [x] Packaged Ember mount (`#ember-application-root`) + `api_host` bootstrap
- [x] Official Capacitor plugins synced
- [x] Debug APK builds
- [x] SQLite + Filesystem plugins + pre-Ember bridges for offline boards
- [ ] Device/emulator login + board load against **local** Rails
- [x] Offline smoke (airplane + cold start + speak with local symbols): Basic view on the iPad simulator and an API 36 Android emulator, app packaged from staging (October 2026)
- [x] iOS simulator smoke test (on a Mac)
- [x] Capacitor 8: `./gradlew assembleDebug bundleRelease` on SDK 36 (APK reports `targetSdkVersion:'36'`)
- [x] Capacitor 8: 16 KB page-size check on the built APK (`zipalign -c -P 16 -v 4`, and every `libsqlcipher.so` ABI has 16 KB LOAD alignment)
- [x] Capacitor 8: `npx cap sync ios` with CocoaPods; `npx cap doctor` passes for Android and iOS
- [x] Capacitor 8: Xcode build (built with Xcode 27.1; App Store Connect requires Xcode 26 or later)
- [ ] Capacitor 8: layout on Android 14 and on Android 15 or later (status bar, bottom button row, keyboard); Capacitor 8 now applies system-bar insets by default. The top inset is tracked in lingolinq/LingoLinq-AAC#1202
- Capacitor 8 raises the minimum OS to Android 7 (API 24) and iOS 15: Android 6 and iOS 14 devices get no further updates. The store listing requirements text should say Android 7 and iOS 15.
- `npm test` runs the bridge tests (Node's built-in runner), including the SQLite bridge and the TTS `category: 'playback'` contract. GitHub Actions (`.github/workflows/ci.yml`) runs that on pull requests and on pushes to `master`; still run it locally before any change to `www/sqlite_bridge.js` or `www/tts_bridge.js`
- [x] Capacitor 8: first iOS cold launch logs "Loading app at" once, not twice (checked on iPad and iPhone simulators; the UIScene template sets a scene storyboard and also builds its own window)

## Before the first store release

Decisions for lingolinq/lingolinq_mobile#4:

- Local boards, the SQLite database, pictures, sounds, app preferences, and WebView storage (`app_webview/`, which holds the session token and the usage log) are excluded from iCloud and from Google cloud backup and device transfer. A new device rebuilds them by syncing. `CapacitorSQLite.iosDatabaseLocation` is `Library/CapacitorDatabase`. Offline files use `LIBRARY_NO_CLOUD` in `www/filesystem_bridge.js`. Android exclusion is `android/app/src/main/res/xml/backup_rules.xml` and `data_extraction_rules.xml`. `android:allowBackup` stays `true`. At API 31 and above that attribute leaves device-to-device transfer on for some devices, so the exclusion rules are what keep this data on the phone.
- SQLCipher stays off (`androidIsEncryption` and `iosIsEncryption` are false) until a passphrase can live only in the iOS Keychain and the Android Keystore. `www/sqlite_bridge.js` opens with `mode: 'no-encryption'`.
- Play Data safety and the App Store privacy label must declare audio, photos, and videos, collected and linked to the user. Those forms are filled in the store consoles, not in this repo.
- The Play category stays Education. COPPA is handled by the supervisor account. If the target audience includes children under 13, the Families policy still applies to the listing. See LingoLinq `docs/native-apps/privacy-data-flow-map.md`.
- The live privacy policy is LingoLinq `app/frontend/app/templates/privacy.hbs`. It covers voice and audio recordings you record (`privacy_security_retention_voice`) and uploaded media, including pictures and videos (`privacy_collect_ugc`). It does not name the camera or speech recognition as their own categories. Have someone check the `InfoPlist.strings` translations before the listing is submitted.

## Deferred (not kickoff)

SQLite offline adapter, `@capacitor/filesystem`, custom `LingoLinqMisc` plugin, Acapela TTS, eye-gaze, IAP (v1.1). See `LingoLinq/docs/native-apps/native-bridge-inventory.md`.

Legacy Cordova (`coughdrop_mobile`) is reference-only — do not extend it for store shipping.
