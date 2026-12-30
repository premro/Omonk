'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function createImporterSandbox(fetchImpl) {
    const store = new Map();
    const sandbox = {
        console,
        Math,
        Date,
        Set,
        Map,
        Array,
        Object,
        String,
        Number,
        Boolean,
        JSON,
        Promise,
        URL,
        Error,
        RegExp,
        fetch: fetchImpl || (async () => ({ ok: false, status: 404, json: async () => ({}) })),
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k)
        },
        location: {
            href: 'https://omonk.example/',
            origin: 'https://omonk.example',
            protocol: 'https:',
            hostname: 'omonk.example',
            pathname: '/'
        },
        window: null
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    vm.createContext(sandbox);
    const code = fs.readFileSync(path.join(__dirname, '..', 'client', 'importer.js'), 'utf8');
    vm.runInContext(code, sandbox, { filename: 'importer.js' });
    return { sandbox, store };
}

async function runImporterSearchTests() {
    let passed = 0;
    let failed = 0;

    async function test(name, fn) {
        try {
            await fn();
            console.log(`  [PASS] ${name}`);
            passed++;
        } catch (err) {
            console.error(`  [FAIL] ${name}:`, err.message);
            failed++;
        }
    }

    console.log('--- Importer, Search, Charts & UI Integrity Tests ---');

    const searchEngine = require('../api/searchEngine');
    const importEngine = require('../api/importEngine');
    const chartStorage = require('../api/chartStorage');

    await test('searchEngine.cleanDisplayText decodes entities and removes @@ artifacts', () => {
        const cleaned = searchEngine.cleanDisplayText('Kaathalae &amp; &#039;96&#39; @@OST   Live');
        assert.strictEqual(cleaned, "Kaathalae & '96' OST Live");
    });

    await test('searchEngine.phonetics produces canonical phonetic keys for Tamil/Hindi transliteration', () => {
        const a = searchEngine.phonetics('Thalapathy');
        const b = searchEngine.phonetics('Talapathy');
        assert(a.length > 0 && a === b, `Expected matching phonetic key for aspirated th/t, got ${a} vs ${b}`);
        const c = searchEngine.phonetics('Vaseegara');
        const d = searchEngine.phonetics('Vasigara');
        assert(c.length > 0 && c === d, `Expected matching phonetic key for ee/i, got ${c} vs ${d}`);
    });

    await test('importEngine.normalizeSpotifyUrl normalizes URIs, strips tracking queries, and rejects untrusted hosts', () => {
        const uri = importEngine.normalizeSpotifyUrl('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M');
        assert.strictEqual(uri.valid, true);
        assert.strictEqual(uri.type, 'playlist');
        assert.strictEqual(uri.id, '37i9dQZF1DXcBWIGoYBM5M');
        assert.strictEqual(uri.cleanUrl, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');

        const tracked = importEngine.normalizeSpotifyUrl('https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl?si=deadbeef');
        assert.strictEqual(tracked.valid, true);
        assert.strictEqual(tracked.type, 'track');
        assert.strictEqual(tracked.cleanUrl, 'https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl');

        const ssrf = importEngine.normalizeSpotifyUrl('https://127.0.0.1/playlist/abc123');
        assert.strictEqual(ssrf.valid, false);
        assert.strictEqual(ssrf.ssrfBlocked, true);
    });

    await test('importEngine.importYouTube blocks private/loopback SSRF URLs immediately', async () => {
        const blocked = await importEngine.importYouTube('http://127.0.0.1/watch?v=dQw4w9WgXcQ');
        assert.strictEqual(blocked.success, false);
        assert(/blocked unsafe/i.test(blocked.error || ''));
    });

    await test('chartStorage.inferTruthfulQualityFromUrl & inferTruthfulBitrateFromUrl never mislabel AAC CDN URLs as FLAC', () => {
        const q = chartStorage.inferTruthfulQualityFromUrl('https://aac.saavncdn.com/015/track_320.mp4', 'FLAC Lossless');
        const br = chartStorage.inferTruthfulBitrateFromUrl('https://aac.saavncdn.com/015/track_320.mp4');
        assert.strictEqual(q, '320 kbps AAC Hi-Fi');
        assert(!/flac|lossless/i.test(br), `Expected AAC label, got ${br}`);

        assert.strictEqual(chartStorage.inferTruthfulQualityFromUrl('https://cdn.example.com/master.flac'), 'FLAC Lossless');
    });

    await test('PlaylistImporter supports createPlaylist, batch addTracksToPlaylist deduping & retryFailedTracks', async () => {
        const { sandbox } = createImporterSandbox(async (url) => {
            if (String(url).includes('/api/import/retry-failed')) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        tracks: [{ id: 'rec_1', title: 'Recovered Track', artist: 'Anirudh Ravichander', duration: 205 }],
                        skippedTracks: [{ title: 'Still Missing', artist: 'Unknown' }]
                    })
                };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        });

        const pl = sandbox.Importer.createPlaylist('Road Trip Mix');
        assert(pl && pl.id);

        const batchRes = sandbox.Importer.addTracksToPlaylist(pl.id, [
            { id: 'tr_a', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander', quality: 'FLAC Lossless' },
            { id: 'tr_a', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander' },
            { id: 'tr_b', title: 'Naatu Naatu', artist: 'M.M. Keeravani' }
        ]);
        assert.strictEqual(batchRes.success, true);
        assert.strictEqual(batchRes.addedCount, 2);
        assert.strictEqual(batchRes.skippedCount, 1);
        assert.strictEqual(sandbox.Importer.getPlaylistById(pl.id).tracks[0].quality, '320 kbps AAC');

        pl._importReport = {
            skippedTracks: [
                { title: 'Recovered Track', artist: 'Anirudh Ravichander' },
                { title: 'Still Missing', artist: 'Unknown' }
            ]
        };
        const retryRes = await sandbox.Importer.retryFailedTracks(pl.id);
        assert.strictEqual(retryRes.addedCount, 1);
        assert.strictEqual(retryRes.remainingCount, 1);
        assert.strictEqual(sandbox.Importer.getPlaylistById(pl.id).tracks.length, 3);
    });

    await test('Spotify and YouTube multi-track imports each create one playlist with all tracks', async () => {
        const { sandbox } = createImporterSandbox(async (url) => {
            if (String(url).includes('/api/import/spotify')) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        type: 'playlist',
                        title: 'Spotify Road Trip',
                        artwork: 'https://art.example/spotify-cover.jpg',
                        tracks: [
                            { id: 'sp_1', title: 'Track One', artist: 'Artist One', streamUrl: 'https://audio.example/one.mp4' },
                            { id: 'sp_2', title: 'Track Two', artist: 'Artist Two', streamUrl: 'https://audio.example/two.mp4' },
                            { id: 'sp_3', title: 'Track Three', artist: 'Artist Three', streamUrl: 'https://audio.example/three.mp4' }
                        ]
                    })
                };
            }
            if (String(url).includes('/api/import/youtube')) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        title: 'YouTube Study Mix',
                        artwork: 'https://art.example/youtube-cover.jpg',
                        tracks: [
                            { id: 'yt_1', title: 'Video One', artist: 'Artist One', streamUrl: 'https://audio.example/one.mp4' },
                            { id: 'yt_2', title: 'Video Two', artist: 'Artist Two', streamUrl: 'https://audio.example/two.mp4' }
                        ]
                    })
                };
            }
            return { ok: false, status: 404, json: async () => ({}) };
        });

        const spotifyPlaylist = await sandbox.Importer.importSpotify('https://open.spotify.com/playlist/road-trip');
        assert.strictEqual(spotifyPlaylist.tracks.length, 3);
        assert.strictEqual(sandbox.Importer.playlists.length, 1, 'Spotify import must create one playlist, not one playlist per track');
        assert.strictEqual(sandbox.Importer.playlists[0].name, 'Spotify Road Trip');

        const youtubePlaylist = await sandbox.Importer.importYouTube('https://www.youtube.com/playlist?list=study-mix');
        assert.strictEqual(youtubePlaylist.tracks.length, 2);
        assert.strictEqual(sandbox.Importer.playlists.length, 2, 'YouTube import must create one additional playlist');
        assert.strictEqual(sandbox.Importer.playlists[0].name, 'YouTube Study Mix');
        assert.deepStrictEqual(Array.from(sandbox.Importer.playlists[0].tracks, track => track.id), ['yt_1', 'yt_2']);
        assert.deepStrictEqual(Array.from(sandbox.Importer.playlists[1].tracks, track => track.id), ['sp_1', 'sp_2', 'sp_3']);
    });

    await test('YouTube importer refuses to save a success response with no tracks', async () => {
        const { sandbox } = createImporterSandbox(async () => ({
            ok: true,
            status: 200,
            json: async () => ({ success: true, title: 'Empty YouTube Playlist', tracks: [] })
        }));
        await assert.rejects(
            () => sandbox.Importer.importYouTube('https://www.youtube.com/playlist?list=empty'),
            /No tracks were found/
        );
        assert.strictEqual(sandbox.Importer.playlists.length, 0);
    });

    await test('PlaylistImporter reports failed local persistence and queues IndexedDB fallback', () => {
        const { sandbox } = createImporterSandbox();
        sandbox.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
        sandbox.window.OfflineEngine = {
            savePlaylistsToDB: async () => true
        };
        sandbox.Importer.playlists = [{
            id: 'pl_persist_test',
            name: 'Persistence test',
            tracks: [{ id: 'track_persist_test', title: 'Test', artist: 'Test Artist', streamUrl: 'https://cdn.example/audio.mp3' }]
        }];
        const result = sandbox.Importer.savePlaylists();
        assert.strictEqual(result.localSaved, false);
        assert.strictEqual(result.indexedDbQueued, true);
    });

    await test('Search ranking keeps combined title and artist matches above unrelated variants', () => {
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');
        const normalizerStart = appJs.indexOf('    function normalizeSearchText(str = \'\') {');
        const scorerStart = appJs.indexOf('    function scoreSearchTrackRelevance(track, query, sourceIndex = 0) {');
        const scorerEnd = appJs.indexOf('    async function executeLiveSearch', scorerStart);
        assert(normalizerStart >= 0 && scorerStart > normalizerStart && scorerEnd > scorerStart);
        const scoringSource = appJs.slice(normalizerStart, scorerEnd);
        const sandbox = { decodeHtmlEntities: value => String(value || '') };
        vm.createContext(sandbox);
        vm.runInContext(scoringSource + '\nthis.scoreSearchTrackRelevance = scoreSearchTrackRelevance;', sandbox);
        const expected = { title: 'Vaseegara', artist: 'Harris Jayaraj' };
        const unrelated = { title: 'Vaseegara Remix', artist: 'DJ Unknown' };
        const titleFirst = sandbox.scoreSearchTrackRelevance(expected, 'Vaseegara Harris Jayaraj');
        const artistFirst = sandbox.scoreSearchTrackRelevance(expected, 'Harris Jayaraj Vaseegara');
        assert(titleFirst > sandbox.scoreSearchTrackRelevance(unrelated, 'Vaseegara Harris Jayaraj'));
        assert(artistFirst > sandbox.scoreSearchTrackRelevance(unrelated, 'Harris Jayaraj Vaseegara'));
    });

    await test('Track renderer normalizes blocked track ID arrays before using Set.has', () => {
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');
        const helperStart = appJs.indexOf('    function normalizeBlockedTrackIds(value) {');
        const helperEnd = appJs.indexOf('    // Helper: HTML Generator for Track Rows', helperStart);
        const rendererStart = appJs.indexOf('    function renderTrackRowsHtml(tracks, isOfflineView = false) {');
        const rendererEnd = appJs.indexOf('    // Stream URL Resolution & Metadata Normalization', rendererStart);
        assert(helperStart >= 0 && helperEnd > helperStart, 'Expected blocked ID normalizer');
        assert(rendererStart > helperEnd && rendererEnd > rendererStart, 'Expected track row renderer');
        const sandbox = { Set, Array, String };
        vm.createContext(sandbox);
        vm.runInContext(
            appJs.slice(helperStart, helperEnd) + '\nthis.normalizeBlockedTrackIds = normalizeBlockedTrackIds;',
            sandbox
        );

        const fromArray = sandbox.normalizeBlockedTrackIds(['track-a', 42, '', null]);
        assert.strictEqual(fromArray.has('track-a'), true);
        assert.strictEqual(fromArray.has('42'), true);
        assert.strictEqual(fromArray.has(''), false);
        assert.strictEqual(fromArray.has('null'), false);

        const fromSet = sandbox.normalizeBlockedTrackIds(new Set(['track-b']));
        assert.strictEqual(fromSet.has('track-b'), true);

        const renderer = appJs.slice(rendererStart, rendererEnd);
        assert(renderer.includes('const blockedIds = normalizeBlockedTrackIds('));
        assert(renderer.includes('blockedIds.has(tid)'));
    });

    await test('Typeahead returns up to eight relevant unique song suggestions', () => {
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');
        const start = appJs.indexOf('    function collectTypeaheadTrackSuggestions(pool, rawQuery, maxResults = 8) {');
        const end = appJs.indexOf('    function generateTypeaheadSuggestions(rawQuery) {', start);
        assert(start >= 0 && end > start, 'Expected typeahead track collector');
        const sandbox = { Array, String, Number, Set, Math };
        vm.createContext(sandbox);
        vm.runInContext(appJs.slice(start, end) + '\nthis.collect = collectTypeaheadTrackSuggestions;', sandbox);
        const pool = Array.from({ length: 12 }, (_, i) => ({ id: 'song-' + i, title: 'Kanmani Song ' + i, artist: 'Artist ' + i }));
        pool.splice(4, 0, { id: 'song-0', title: 'Kanmani Song Duplicate', artist: 'Artist' });
        const results = sandbox.collect(pool, 'kanmani', 8);
        assert.strictEqual(results.length, 8);
        assert.strictEqual(new Set(results.map(track => track.id)).size, 8);
        assert.strictEqual(results[0].title, 'Kanmani Song 0');
        assert.strictEqual(sandbox.collect(pool, '   ', 8).length, 0);
    });

    await test('Selected tracks reveal the create playlist toolbar and fit responsive list widths', () => {
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');
        const css = fs.readFileSync(path.join(__dirname, '..', 'client', 'styles.css'), 'utf8');
        assert(appJs.includes("bar.classList.toggle('active', count > 0)"));
        assert(appJs.includes("bar.querySelector('#bulkCreatePlaylistBtn')"));
        assert(appJs.includes('openCreatePlaylistModal(items)'));
        assert(css.includes('.bulk-playlist-bar.active { display: flex; }'));
        assert(css.includes('@container content-pane (max-width: 880px)'));
        assert(css.includes('@container content-pane (max-width: 620px)'));
        assert(css.includes('.track-row .track-album { display: none !important; }'));
    });

    await test('Browse category failures and empty results render retryable states', () => {
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');
        const start = appJs.indexOf('async function renderBrowseView()');
        const end = appJs.indexOf('// --- Device Profile Manager', start);
        assert(start >= 0 && end > start, 'Expected Browse view implementation');
        const browseSource = appJs.slice(start, end);
        assert(browseSource.includes('[Browse] Failed to load category:'));
        assert(browseSource.includes('data-category-retry'));
        assert(browseSource.includes('No tracks found'));
        assert(browseSource.includes('if (!res.ok) throw new Error'));
    });

    await test('Frontend index.html & app.js preserve v9.3.8, Buy Me a Coffee URL, dislike UI, and XSS-safe rendering', () => {
        const html = fs.readFileSync(path.join(__dirname, '..', 'client', 'index.html'), 'utf8');
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');

        assert(html.includes('https://buymeacoffee.com/premro'), 'Buy Me a Coffee URL must match verbatim');
        assert(html.includes('id="playerDislikeBtn"'), 'Dislike button must exist in player bar');
        assert(!/\bonerror\s*=\s*['"]/i.test(appJs), 'client/app.js must not contain inline onerror HTML sinks');
        assert(appJs.includes('CURRENT_APP_VERSION = "9.3.8"'), 'app.js CURRENT_APP_VERSION must be 9.3.8');
        assert(appJs.includes('function escapeHtml(') && appJs.includes('function sanitizeUrl('));
        assert(appJs.includes('dislikeTrack'));
        assert(appJs.includes("const list = document.createElement('div')") && appJs.includes("title.textContent = String(track?.title || track?.name || 'Unknown track')"), 'search fallback must render returned songs with safe DOM text');
    });


    await test('v9.3.8 regression: typeahead merges live + local up to 8 unique songs and dedupes across IDs', () => {
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');
        const cStart = appJs.indexOf('    function collectTypeaheadTrackSuggestions(pool, rawQuery, maxResults = 8) {');
        const mStart = appJs.indexOf('    function mergeTypeaheadTrackSuggestions(liveTracks, localTracks, rawQuery, maxResults = 8) {');
        const gStart = appJs.indexOf('    function generateTypeaheadSuggestions(rawQuery) {');
        assert(cStart !== -1 && mStart !== -1 && gStart !== -1, 'typeahead helper functions must exist');

        const sandbox = { Set, Map, Array, String, Number, Math, Object, RegExp };
        vm.createContext(sandbox);
        vm.runInContext(
            appJs.slice(cStart, gStart) +
            '\nthis.collect = collectTypeaheadTrackSuggestions;' +
            '\nthis.merge = mergeTypeaheadTrackSuggestions;',
            sandbox
        );

        const crossIdDupes = [
            { id: 'saavn_1', title: 'Munbe Vaa', artist: 'A.R. Rahman', album: 'Sillunu Oru Kaadhal' },
            { id: 'yt_1', title: 'Munbe Vaa', artist: 'A.R. Rahman', album: 'Sillunu Oru Kaadhal' },
            { id: 'saavn_2', title: 'Munbe Vaa (LoFi)', artist: 'A.R. Rahman', album: 'Mix' }
        ];
        const deduped = sandbox.collect(crossIdDupes, 'munbe', 8);
        assert.strictEqual(deduped.length, 2, 'Cross-ID duplicate title+artist must be removed');

        const live = [1, 2, 3, 4, 5].map(i => ({ id: 'live_' + i, title: `Hukum Track ${i}`, artist: 'Anirudh' }));
        const local = [4, 5, 6, 7, 8, 9].map(i => ({ id: 'local_' + i, title: `Hukum Track ${i}`, artist: 'Anirudh' }));
        const merged = sandbox.merge(live, local, 'hukum', 8);
        assert.strictEqual(merged.length, 8, 'Merged live + local suggestions must keep up to 8 unique songs');
        assert(!appJs.includes('rawTracks.slice(0, 4)'), 'Live suggest handler must not cap suggestions to 4');
    });

    await test('v9.3.8 regression: Importer supports renamePlaylist and moveTrackInPlaylist persistence', () => {
        const importerSrc = fs.readFileSync(path.join(__dirname, '..', 'client', 'importer.js'), 'utf8');
        assert(importerSrc.includes('renamePlaylist(id, newName'), 'Importer.renamePlaylist must exist');
        assert(importerSrc.includes('moveTrackInPlaylist(playlistId, fromIndex, toIndex)'), 'Importer.moveTrackInPlaylist must exist');
    });

    await test('v9.3.8 regression: boot guard ignores optional analytics, manifest synced, responsive rules present', () => {
        const html = fs.readFileSync(path.join(__dirname, '..', 'client', 'index.html'), 'utf8');
        const css = fs.readFileSync(path.join(__dirname, '..', 'client', 'styles.css'), 'utf8');
        const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'client', 'manifest.json'), 'utf8'));
        const appJs = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');

        assert(html.includes('data-optional="true" src="/_vercel/insights/script.js"'), 'Vercel analytics must be marked optional');
        assert(html.includes("url.includes('/_vercel/')"), 'Boot error handler must ignore /_vercel/ script failures');
        assert(!html.includes('id="playerArt" class="player-art" src="assets/foryou_radar.jpg" alt="Cover" onerror='), 'playerArt must not use inline onerror');
        assert.strictEqual(manifest.version, '9.3.8', 'manifest.json version must stay synced');
        assert(css.includes('@media (min-width: 1200px)'), 'Docked side-panel breakpoint must be 1200px so 1024px tablets do not overlap');
        assert(/\.platform-status-bar\s*\{\s*display:\s*none\s*!important;/.test(css), 'Fake mobile status bar must be hidden in real browsers');
        assert(appJs.includes('if (window.innerWidth >= 1200)'), 'app.js must auto-open side panel only at >= 1200px');
    });

    await test('v9.3.8 regression: podcasts static require, track row overflow, scroll perf, and privacy cleanup', () => {
        const podSrc = fs.readFileSync(path.join(__dirname, '..', 'api', 'podcastsEngine.js'), 'utf8');
        const css = fs.readFileSync(path.join(__dirname, '..', 'client', 'styles.css'), 'utf8');
        const pkgSrc = fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8');
        const idxHtml = fs.readFileSync(path.join(__dirname, '..', 'client', 'index.html'), 'utf8');
        const resolvePy = fs.readFileSync(path.join(__dirname, '..', 'client', 'resolve_all_artwork.py'), 'utf8');

        assert(podSrc.includes("require('./verified_podcasts.json')"), 'podcastsEngine must statically require verified_podcasts.json for Vercel bundling');
        assert(css.includes('content-visibility: auto;'), 'track rows must use content-visibility: auto for scroll perf');
        assert(css.includes('.track-row.track-row--managed'), 'owned playlist rows must reserve managed layout space');
        assert(css.includes('max-content !important'), 'track-actions column must size to max-content to prevent overlap');
        assert(!css.includes('background-attachment: fixed'), 'body must not use background-attachment: fixed');
        assert(!/zoho/i.test(pkgSrc), 'package.json must not contain company name');
        assert(!/@/.test(JSON.parse(pkgSrc).author || ''), 'package.json author must not contain an email address');
        assert(!/zohocatalyst|zohoweb/i.test(idxHtml), 'index.html must not contain legacy company hostnames');
        assert(!resolvePy.includes('/Users/prem-19467'), 'resolve_all_artwork.py must not contain hardcoded local user paths');
    });

    return { passed, failed };
}

if (require.main === module) {
    runImporterSearchTests().then(({ passed, failed }) => {
        console.log(`Importer & Search suite: ${passed} passed, ${failed} failed`);
        if (failed > 0) process.exit(1);
    });
}

module.exports = runImporterSearchTests;

