# Omonk — 320 kbps AAC & Studio DSP Music Streaming Platform (`v9.3.8`)

Omonk is a multi-lingual music streaming web app, Progressive Web App (PWA), and Android Capacitor wrapper built for **Vercel** and local Node.js runtimes with zero paid API keys and local-first device storage.

---

## Vercel Cron Security

The scheduled chart refresh explicitly requests a forced sync and is protected by the `CRON_SECRET` environment variable. Configure a strong secret in the Vercel project environment for deployments that execute the cron job. Vercel sends this as an `Authorization: Bearer <CRON_SECRET>` header. Missing or invalid credentials are rejected. Manual non forced chart refresh remains rate limited.

## Highlights

- **Honest Audio Pipeline**: Streams upstream **320 kbps AAC** (and 160 / 96 kbps Data Saver tiers) through a custom Web Audio **32-bit float Studio DSP** pipeline featuring a **-16 LUFS Sound Check** loudness normalizer, **-1.0 dBTP True-Peak Limiter**, 10-band EQ, anti-vibration subsonic filter, vocal clarity filter, and Mid-Side Spatial Soundstage (`client/player.js`).
- **Multi-Lingual Live Charts & Discovery**: Syncs and blends charts across **11 languages** (Tamil, Telugu, Hindi, Malayalam, Kannada, Punjabi, English, Spanish, K-Pop, Japanese, French) via `/api/charts` and `/api/sync-charts` with optional Vercel KV / Upstash Redis & Vercel Blob persistence (`api/chartStorage.js`).
- **Personalized Vibe Radio & Dislike Filtering**: TF-IDF + acoustic vibe matching (`client/vibeEngine.js`, `client/recommender.js`) with language locking, artist/album cooldowns, and one-click **Not Interested / Dislike** track suppression (`ProfileManager.blockTrack`) persisted per local device profile.
- **Multi-Select Song Picker & Playlist Builder**: Select multiple tracks across charts, search results, artist pages, and library views to create a new playlist or batch-add tracks to existing playlists (`Importer.addTracksToPlaylist`), alongside one-click retry for unmatched imported tracks (`Importer.retryFailedTracks`).
- **Reliable Lock-Screen & Background Playback**: Unified `MediaSessionService` (`client/media-session-service.js`) bridging browser MediaSession and Capacitor `@capgo/capacitor-media-session` with transition tokens, hardware skip deduplication, Android foreground playback permissions (`WAKE_LOCK`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`), and battery-friendly visibility-paused UI polling.
- **Security Hardened**:
  - DNS-pinned private/loopback/link-local SSRF blocker (`api/security.js`) across Spotify, YouTube, lyrics, artwork, and stream proxies.
  - Strict audio/media host allowlist + sandboxed CSP headers on `/api/stream`.
  - Timing-safe `CRON_SECRET` authorization gating for privileged cache writes (`?force=true`), plus per-IP sliding-window rate limiting and error redaction.
  - XSS-hardened DOM rendering (`escapeHtml`, `sanitizeUrl`, capture-phase image fallbacks) across `client/app.js`.
- **Interactive Tools**: Synchronized lyrics (`client/lyrics.js`), interactive piano roll (`client/pianoRoll.js`), Spotify/YouTube/CSV playlist importer (`client/importer.js`), podcasts browser (`api/podcastsEngine.js`), and IndexedDB (`LosslessAudioDB`) offline downloads (`client/offline.js`).

---

## Support the Project

If you enjoy Omonk and want to support ongoing development:

- **Buy Me a Coffee**: [https://buymeacoffee.com/premro](https://buymeacoffee.com/premro)

---

## Quick Start (Local Development)

Requires Node.js >= 18 (`vercel.json` / `.github/workflows/ci.yml` target Node 20):

```bash
# Start local server (serves ./client + /api/* router on http://localhost:3000)
npm start
```

### Verification & Test Commands

```bash
# Syntax check core server, API, and client files
npm run lint:syntax

# Build & integrity verification (used by Vercel)
npm run build

# Modular test suites (security, playback/MediaSession/vibe/SW, importer/search/UI) + piano tests
npm test

# Full end-to-end feature suite (spawns local HTTP server + simulated playback/import checks)
npm run test:features
```

---

## Environment Variables (Vercel / Production)

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `CRON_SECRET` | Recommended | Bearer / `x-cron-secret` token authorizing `/api/sync-charts?force=true` |
| `OMONK_SYNC_TOKEN` | Optional | Alternate sync authorization token checked alongside `CRON_SECRET` |
| `KV_REST_API_URL` & `KV_REST_API_TOKEN` | Optional | Persistent Vercel KV / Upstash Redis chart snapshot store |
| `BLOB_READ_WRITE_TOKEN` | Optional | Fallback Vercel Blob persistence for synced chart snapshots |
| `PORT` | Optional | Local dev server port in `server.js` (defaults to `3000`) |

---

## Android Capacitor Build

Android native configuration (`android/app/src/main/AndroidManifest.xml` & `android/app/build.gradle`, `versionCode 10`, `versionName "9.3.8"`) includes `INTERNET`, `WAKE_LOCK`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, and `POST_NOTIFICATIONS`.

```bash
npm run sync:android
# Or full debug APK build:
npm run build:android
```

See [`ANDROID_BUILD.md`](ANDROID_BUILD.md) for APK signing and Capacitor setup details.

---

## Project Structure

```text
Omonk/
├── api/                         # Vercel Serverless API routes & engines
│   ├── index.js                 # Core /api/* router with security headers & rate limiting
│   ├── security.js              # Pinned SSRF guard, media host allowlist, CRON auth, rate limiter
│   ├── chartStorage.js          # Chart persistence (KV / Blob / /tmp) + stream quality inference
│   ├── searchEngine.js          # Phonetic & fuzzy search + relevance ranking
│   ├── resolveEngine.js         # Upstream stream resolver
│   ├── importEngine.js          # Spotify, YouTube & text playlist importer
│   ├── lyricsEngine.js          # Synced/plain lyrics fetcher
│   ├── pianoEngine.js           # Harmonic piano roll transcription
│   ├── podcastsEngine.js        # Verified podcast streams & episodes
│   ├── vibeEngineServer.js      # Server-side track radio recommendations
│   ├── chartsData.json          # Bundled regional charts snapshot
│   └── weekly_cache.json        # Weekly hits cache
├── client/                      # Web App & PWA served at / (and synced to Android)
│   ├── index.html               # App shell, player controls, Dislike & Buy Me a Coffee CTA
│   ├── app.js                   # View controller, multi-select playlist builder, XSS-safe DOM
│   ├── styles.css               # Theme, multi-select bar, responsive layout & focus styles
│   ├── player.js                # AudioPlayerEngine (320 kbps AAC + Studio DSP & limiter)
│   ├── media-session-service.js # Browser + Capacitor lock-screen bridge
│   ├── vibeEngine.js            # Language-locked Vibe Radio & similarity engine
│   ├── recommender.js           # Personalized ranking & taste learning
│   ├── profile.js               # Device profile storage & disliked/blocked track lists
│   ├── importer.js              # Client playlist CRUD, batch add & retry failed tracks
│   ├── offline.js               # IndexedDB (LosslessAudioDB v2) offline cache
│   ├── sw.js                    # Service Worker (lossless-studio-v9.3.8)
│   ├── version.json             # App version metadata (9.3.8)
│   └── manifest.json            # PWA manifest
├── tests/                       # Modular test suites
│   ├── run.js                   # Test runner executing all *.test.js modules
│   ├── security.test.js         # SSRF, media allowlist, auth, rate limit, traversal tests
│   ├── playback-vibe.test.js    # Dislike blocking, Vibe language lock, MediaSession & SW tests
│   └── importer-search.test.js  # Importer, search phonetics, quality truth & UI integrity tests
├── scripts/
│   └── verify-web-build.js      # Vercel & CI build verification
├── .github/workflows/
│   ├── ci.yml                   # Syntax, build & test workflow
│   └── security.yml             # NPM audit + security test suite
├── server.js                    # Zero-dependency local dev server + /api router
├── vercel.json                  # Vercel routing, rewrites & security headers
└── package.json                 # Version 9.3.8 scripts & Capacitor dependencies
```
