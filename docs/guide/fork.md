---
title: Make Your Own Utopia
summary: Fork the repo and ship it as your own app, with your name, ids, domain, sign-ins, starter apps and AI server baked in.
---

# Make Your Own Utopia

Utopia is built to be forked. One file, `brand.json`, says who the app is and what it ships with. Change that file, publish, and the Release workflow builds your web app, Android app and Mac app under your name. Nothing else in the code names Utopia's ids, links, domain or repo, so pulling in upstream updates stays easy.

## The five steps

1. **Fork** the repo on GitHub with all its branches: releases need the `tools` branch, and `apps` is the 1,000-app catalog.
2. **Run** `npm install`, then `git fetch origin tools && git archive FETCH_HEAD handtools/scripts/fork-init.mts | tar -x --strip-components=1 && npx tsx scripts/fork-init.mts` (the script is kept on the `tools` branch), or fill in `brand.json` by hand from the table below. The script asks for your app's name, ids, link scheme, domain and what to ship, then writes `brand.json`. It prints what to set up outside the repo (redirect addresses, Google's client ids, GitHub Pages).
3. **Turn on GitHub Pages**: Settings › Pages › Source "GitHub Actions". With a custom domain, add a CNAME record at your DNS pointing to `<you>.github.io`.
4. **Optional Android build**: set the repository variable `ANDROID_RELEASE` to `on` (Settings › Secrets and variables › Actions) and add the secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without the variable no Android app is built; with it and no secrets the job fails: a release is never signed with the public debug key.
5. **Release**: set `version` in `app.json`, commit, and publish to your `main` with the mirror script, which runs every check on your machine first (the release process: `docs/maintainer/release.md`). When the CI run that starts on `main` is green, tag that published commit (such as `v1.0.0`), send the tag to GitHub, and start the workflow: Actions › Release › **Run workflow**, with the tag. It refuses any other commit. It deploys the web app, builds the Mac DMG (and the APK) and publishes a GitHub release.

Check nothing still names someone else's app, and that every app `bundle` names (`starters`, `solo`, `lock`) exists in `apps/`: `npm run brand:check` (CI runs it too).

## What brand.json holds

| Field | What it is |
| --- | --- |
| `name` | The name on the home screen, the window and the installed web app |
| `id` | iOS bundle id and Android package, like `com.example.app`. Pick it once: stores tie your app to it |
| `macId` | The Mac app's bundle id |
| `scheme` | Links into your app: `<scheme>://run/…`, `<scheme>://oauth` |
| `domain` | Your web app's custom domain, or empty for `<you>.github.io/<repo>` |
| `repo` | `owner/name` on GitHub: help links, the catalog, releases |
| `sources` | App catalog links every new install starts with |
| `google` | Google OAuth client ids for web, iOS and Android: Google Drive connects in one tap |
| `pushProjectId` | An Expo project id, to turn on push from outside |
| `bundle` | What a new install starts with (below) |
| `crash` | Optional. Where users can send crash reports: `{ "to": "https://github.com/<you>/<repo>/issues/new" }`, a `mailto:` address, or your own `https://` endpoint with `"key"`, the x25519 public key reports are sealed to. Left out, reports never leave the device. See [Privacy](privacy.md#crash-reports) |

Client ids are public by design: sign-in uses PKCE and no secret. Never put a secret, key or password in `brand.json`; it ships inside the app.

A crash `key` is public too. Make the pair with `newHook()` from `src/utopia/hookbox.ts`: put `hookIdOf(priv)` in `brand.json` and keep `priv` on your server. Your endpoint receives `{ "v": 1, "box": "…" }`; `openBox(priv, box)` gives back the report text the user saw.

### What it ships with: `bundle`

| Option | What it does |
| --- | --- |
| `starters` | The apps on the home screen at first run, by id from `apps/` | (default list: `packages/runtime/starters.json`; Discover families: `families.json`; an empty `ids` in `curated.json` browses every app; MCP presets: `src/shell/sys/mcp-presets.json`)
| `solo` | Ship as one app: your fork opens as that app, with its name, icon and colour |
| `lock` | Kiosk: lock to one app at first run (set an exit code in Settings) |
| `hide` | Leave out `create` (make apps with AI), `chat` (Ask across your apps) or `discover` (get more apps); also `settings/<section>`, `home/comingUp` or a route like `/scan` |
| `profile` | A named shell profile that leaves out more, like `slim` (see [Apps that add to Utopia](shell-contributions.md)) |
| `ai` | A default AI server and model, no key: your Ollama, LiteLLM or company gateway |
| `relay` | The sync relay new installs fill in |

These apply once, at a device's first run. After that the person using the app can change them in Settings.

## Ideas: why fork

**Your own single-purpose app.** Ship one app from the catalog as a real store app. A practice looper, a habit tracker or a kids' reward chart, under your name with its own icon:

```json
"bundle": { "solo": "audio-loop", "hide": ["create", "chat", "discover"] }
```

**A family edition.** Your family's shared shopping, chores and calendar apps on everyone's phone. Your own relay keeps them in sync, and Google Drive connects in one tap with your client ids:

```json
"google": { "web": "…", "ios": "…", "android": "…" },
"bundle": { "starters": ["food", "habits", "my-day", "family-chores"], "relay": "https://sync.example.family" }
```

**A classroom or shop kiosk.** Tablets that open straight into one app (a timer, a sign-in sheet, a price list) and stay there:

```json
"bundle": { "lock": "focus-break-timer", "hide": ["create", "chat", "discover"] }
```

**A private, offline AI build.** Make apps and ask questions with a model you run, so no data leaves your network:

```json
"bundle": { "ai": { "url": "http://ollama.local:11434/v1", "model": "llama3.1" } }
```

**A team or company edition.** Your own signed catalog of internal tools (publish it with `scripts/publish.mts` to your fork's `apps` branch) and your company's AI gateway:

```json
"sources": ["https://raw.githubusercontent.com/acme/tools/apps/index.json"],
"bundle": { "ai": { "url": "https://ai.acme.internal/v1" }, "hide": ["discover"] }
```

**A white-label product.** Build apps for clients as JSON files, and ship each client their own branded app from one fork per client.

## Keeping up with upstream

Your changes live in `brand.json` (and any apps you add), so pulling updates rarely conflicts:

```bash
git remote add upstream https://github.com/vaddisrinivas/utopia.git
```

```bash
git pull upstream main
```

## Limits

- The words "Utopia" inside some screens and help pages stay: they name the platform your app runs on.
- iOS builds need a Mac with Xcode and your Apple team; the Release workflow builds web, Android and Mac only.
- Changing `id` after a store release makes a different app to the stores. Changing `scheme` breaks links and NFC tags made earlier.
- The license allows personal, non-commercial and internal business use; selling a fork needs permission (see LICENSE).
