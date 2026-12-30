'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function createClientSandbox({ fetchImpl, userAgent = 'OmonkPlaybackTestRunner', platform = 'MacIntel', maxTouchPoints = 0 } = {}) {
    const storageStore = new Map();
    const registeredHandlers = {};
    const clearedHandlers = new Set();

    const msMock = {
        metadata: null,
        playbackState: 'none',
        positionState: null,
        setActionHandler(action, fn) {
            if (fn === null) {
                clearedHandlers.add(action);
                delete registeredHandlers[action];
            } else {
                registeredHandlers[action] = fn;
            }
        },
        setPositionState(state) {
            this.positionState = state;
        }
    };

    const createMockAudio = () => ({
        src: '',
        currentSrc: '',
        paused: true,
        ended: false,
        currentTime: 0,
        duration: 210,
        volume: 1,
        preload: 'auto',
        crossOrigin: 'anonymous',
        style: {},
        setAttribute() {},
        removeAttribute() {},
        addEventListener() {},
        removeEventListener() {},
        load() {},
        pause() { this.paused = true; },
        play() { this.paused = false; return Promise.resolve(); }
    });

    function createMockAudioContext() {
        const makeParam = (v = 0) => ({
            value: v,
            setValueAtTime(val) { this.value = val; }
        });
        const makeNode = (extra = {}) => ({
            connect() { return this; },
            disconnect() {},
            ...extra
        });
        return {
            state: 'running',
            currentTime: 0,
            sampleRate: 48000,
            destination: {},
            resume: () => Promise.resolve(),
            createMediaElementSource: () => makeNode(),
            createBiquadFilter: () => makeNode({ type: 'peaking', frequency: makeParam(1000), gain: makeParam(0), Q: makeParam(1) }),
            createGain: () => makeNode({ gain: makeParam(1) }),
            createDynamicsCompressor: () => makeNode({ threshold: makeParam(-1), knee: makeParam(6), ratio: makeParam(8), attack: makeParam(0.003), release: makeParam(0.16) }),
            createAnalyser: () => makeNode({ fftSize: 128, smoothingTimeConstant: 0.8, frequencyBinCount: 64, getByteFrequencyData() {} }),
            createChannelSplitter: () => makeNode(),
            createChannelMerger: () => makeNode()
        };
    }

    const fakeAudio = createMockAudio();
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
        URLSearchParams,
        AbortController,
        RegExp,
        Error,
        setTimeout: (fn, ms, ...args) => {
            const h = setTimeout(fn, ms, ...args);
            if (h && typeof h.unref === 'function') h.unref();
            return h;
        },
        clearTimeout,
        setInterval: (fn, ms, ...args) => {
            const h = setInterval(fn, ms, ...args);
            if (h && typeof h.unref === 'function') h.unref();
            return h;
        },
        clearInterval,
        queueMicrotask: (fn) => Promise.resolve().then(fn),
        requestAnimationFrame: (fn) => setTimeout(fn, 0),
        cancelAnimationFrame: (id) => clearTimeout(id),
        fetch: fetchImpl || (async () => ({ ok: false, status: 404, json: async () => ({}) })),
        navigator: {
            mediaSession: msMock,
            audioSession: { type: 'auto' },
            platform,
            maxTouchPoints,
            onLine: true,
            userAgent
        },
        AudioContext: createMockAudioContext,
        webkitAudioContext: createMockAudioContext,
        MediaMetadata: function MediaMetadata(init) { Object.assign(this, init); },
        Audio: function Audio() { return createMockAudio(); },
        localStorage: {
            length: 0,
            key: (i) => Array.from(storageStore.keys())[i] || null,
            getItem: (k) => (storageStore.has(k) ? storageStore.get(k) : null),
            setItem: (k, v) => {
                storageStore.set(k, String(v));
                sandbox.localStorage.length = storageStore.size;
            },
            removeItem: (k) => {
                storageStore.delete(k);
                sandbox.localStorage.length = storageStore.size;
            }
        },
        document: {
            body: { appendChild() {} },
            head: { appendChild() {} },
            createElement: () => createMockAudio(),
            getElementById: (id) => (id === 'audioPlayer' ? fakeAudio : null),
            addEventListener() {},
            removeEventListener() {},
            hidden: false
        },
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {},
        location: { href: 'http://127.0.0.1/', origin: 'http://127.0.0.1', hostname: '127.0.0.1', pathname: '/', search: '' },
        window: null
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);

    const files = ['profile.js', 'media-session-service.js', 'algorithm.js', 'vibeEngine.js', 'recommender.js', 'alacEngine.js', 'player.js'];
    for (const file of files) {
        const code = fs.readFileSync(path.join(__dirname, '..', 'client', file), 'utf8');
        vm.runInContext(code, sandbox, { filename: file });
    }

    return { sandbox, msMock, registeredHandlers, clearedHandlers, storageStore };
}

async function runPlaybackVibeTests() {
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

    console.log('--- Playback, MediaSession, Vibe & SW Tests ---');

    await test('ProfileManager.blockTrack isolates disliked track IDs and normalized titles', () => {
        const { sandbox } = createClientSandbox();
        const ok = sandbox.ProfileManager.blockTrack({
            id: 'dislike_101',
            title: 'Unwanted Song',
            artist: 'Some Artist'
        });
        assert.strictEqual(ok, true);
        assert(sandbox.ProfileManager.getBlockedTrackIds().includes('dislike_101'));
        assert(sandbox.ProfileManager.getBlockedTrackTitles().includes('unwanted song'));
        const taste = sandbox.ProfileManager.getUserTaste();
        assert(taste.blockedTracks.includes('dislike_101'));
        assert(taste.blockedTrackTitles.includes('unwanted song'));
    });

    await test('VibeEngine.getVibeRadioQueue locks seed language & excludes disliked tracks', async () => {
        const mockRadioTracks = [
            { id: 'tam_keep', title: 'Munbe Vaa', artist: 'A.R. Rahman', album: 'Sillunu Oru Kaadhal', language: 'tamil', duration: 240, streamUrl: 'https://aac.saavncdn.com/01/munbe_320.mp4' },
            { id: 'tam_bad_id', title: 'Blocked By ID', artist: 'Yuvan Shankar Raja', album: 'Paiyaa', language: 'tamil', duration: 220, streamUrl: 'https://aac.saavncdn.com/02/bad_320.mp4' },
            { id: 'tam_bad_title', title: 'Skip This Melody', artist: 'Harris Jayaraj', album: 'Vaaranam Aayiram', language: 'tamil', duration: 215, streamUrl: 'https://aac.saavncdn.com/03/skip_320.mp4' },
            { id: 'hin_cross', title: 'Tum Hi Ho', artist: 'Arijit Singh', album: 'Aashiqui 2', language: 'hindi', duration: 260, streamUrl: 'https://aac.saavncdn.com/04/tum_320.mp4' }
        ];
        const { sandbox } = createClientSandbox({
            fetchImpl: async (url) => {
                if (String(url).includes('/api/radio')) {
                    return {
                        ok: true,
                        status: 200,
                        json: async () => ({
                            success: true,
                            seed: { lang: 'tamil', vibe: 'romantic' },
                            tracks: mockRadioTracks
                        })
                    };
                }
                return { ok: false, status: 404, json: async () => ({}) };
            }
        });

        sandbox.ProfileManager.blockTrack({ id: 'tam_bad_id', title: 'Something Else', artist: 'Yuvan Shankar Raja' });
        sandbox.ProfileManager.blockTrack({ id: 'other_id', title: 'Skip This Melody', artist: 'Harris Jayaraj' });

        const seed = {
            id: 'tam_seed',
            title: 'Vaseegara',
            artist: 'Harris Jayaraj',
            album: 'Minnale',
            language: 'tamil',
            duration: 280
        };
        const queue = await sandbox.VibeEngine.getVibeRadioQueue(seed, 10, []);
        const ids = queue.map(t => t.id);

        assert.strictEqual(ids[0], 'tam_seed');
        assert(ids.includes('tam_keep'), 'Expected matching Tamil candidate to remain in queue');
        assert(!ids.includes('tam_bad_id'), 'Expected blocked ID to be excluded from radio queue');
        assert(!ids.includes('tam_bad_title'), 'Expected blocked title to be excluded from radio queue');
        assert(!ids.includes('hin_cross'), 'Expected cross-language track to be excluded when seed language is Tamil');
    });

    await test('iOS Safari registers a Media Session nexttrack action and exposes the player next control', () => {
        const { sandbox, registeredHandlers } = createClientSandbox({
            userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
            platform: 'iPhone',
            maxTouchPoints: 5
        });
        assert.strictEqual(sandbox.MediaSessionService.isIOSWeb, true);
        sandbox.MediaSessionService.setHandlers({
            play: () => {},
            pause: () => {},
            previoustrack: () => {},
            nexttrack: () => {}
        }, true, false);
        assert.strictEqual(typeof registeredHandlers.nexttrack, 'function');
        const html = fs.readFileSync(path.join(__dirname, '..', 'client', 'index.html'), 'utf8');
        const styles = fs.readFileSync(path.join(__dirname, '..', 'client', 'styles.css'), 'utf8');
        assert(html.includes('id="nextBtn"'), 'The main player must contain a next track control');
        assert(/#prevBtn[\s\S]*?#nextBtn[\s\S]*?display:\s*inline-flex/i.test(styles), 'The mobile player layout must keep the next track control visible');
    });

    await test('mobile ended fallback is not discarded by the duplicate ended guard', () => {
        const playerSource = fs.readFileSync(path.join(__dirname, '..', 'client', 'player.js'), 'utf8');
        assert(playerSource.includes('if (this._endAdvanceTriggered && this._isTrackSwitching) return;'));
        assert(!playerSource.includes('if (this._endAdvanceTriggered && el.ended) return;'));
    });

    await test('MediaSessionService syncs metadata, playbackState, position bounds, and dedupes nexttrack', async () => {
        const { sandbox, msMock, registeredHandlers } = createClientSandbox();
        let nextCalls = 0;
        let seekToPos = -1;
        sandbox.MediaSessionService.setHandlers({
            play: () => {},
            pause: () => {},
            previoustrack: () => {},
            nexttrack: () => { nextCalls++; },
            seekto: (d) => { seekToPos = d.seekTime; }
        }, true, false);

        await sandbox.MediaSessionService.setMetadata(
            { title: 'Kaathalae Kaathalae', artist: 'Govind Vasantha', album: '96' },
            'https://c.saavncdn.com/123/art_500x500.jpg',
            'track_96'
        );
        await sandbox.MediaSessionService.setPlaybackState('playing', true);
        await sandbox.MediaSessionService.setPositionState({ duration: 195, position: 999, playbackRate: 1 }, true);

        assert.strictEqual(msMock.metadata.title, 'Kaathalae Kaathalae');
        assert.strictEqual(msMock.metadata.artist, 'Govind Vasantha');
        assert.strictEqual(msMock.playbackState, 'playing');
        assert.strictEqual(msMock.positionState.position, 195, 'Position must clamp to track duration');

        registeredHandlers.nexttrack({});
        registeredHandlers.nexttrack({});
        assert.strictEqual(nextCalls, 1, 'Duplicate hardware nexttrack event within 250ms must be deduped');

        registeredHandlers.seekto({ seekTime: 42 });
        assert.strictEqual(seekToPos, 42);
    });

    await test('AudioPlayer.getAudioFormatInfo never mislabels AAC _320.mp4 streams as FLAC or Lossless', () => {
        const { sandbox } = createClientSandbox();
        const aacFmt = sandbox.AudioPlayer.getAudioFormatInfo({
            title: 'Test Track',
            quality: 'FLAC 24-bit/96kHz',
            streamUrl: 'https://aac.saavncdn.com/999/song_320.mp4'
        });
        assert.strictEqual(aacFmt.isLossless, false);
        assert.strictEqual(aacFmt.codec, 'AAC-LC');
        assert(aacFmt.label.includes('320 kbps AAC'));

        const flacFmt = sandbox.AudioPlayer.getAudioFormatInfo({
            title: 'True FLAC Track',
            streamUrl: 'https://cdn.example.com/audio/master.flac'
        });
        assert.strictEqual(flacFmt.isLossless, true);
        assert.strictEqual(flacFmt.codec, 'FLAC');
    });

    await test('Service Worker uses v9.3.8 cache name and bypasses cross-origin & /api/ fetches', () => {
        const swCode = fs.readFileSync(path.join(__dirname, '..', 'client', 'sw.js'), 'utf8');
        const listeners = {};
        const swSandbox = {
            URL,
            Response: function Response(body, init) { this.body = body; this.status = init?.status || 200; },
            Promise,
            caches: {
                open: async () => ({ add: async () => {}, put: async () => {} }),
                keys: async () => [],
                delete: async () => true,
                match: async () => null
            },
            fetch: async () => ({ status: 200, clone: () => ({}) }),
            self: null
        };
        swSandbox.self = {
            location: { origin: 'https://omonk.vercel.app' },
            registration: { active: null },
            clients: { claim: async () => {} },
            skipWaiting: async () => {},
            addEventListener: (evt, cb) => { listeners[evt] = cb; }
        };
        vm.createContext(swSandbox);
        vm.runInContext(swCode + '\n__cacheName = CACHE_NAME;', swSandbox, { filename: 'sw.js' });

        assert.strictEqual(swSandbox.__cacheName, 'lossless-studio-v9.3.8');

        let respondedApi = false;
        listeners.fetch({
            request: { method: 'GET', url: 'https://omonk.vercel.app/api/version', headers: { has: () => false }, destination: '', mode: 'cors' },
            respondWith: () => { respondedApi = true; }
        });
        assert.strictEqual(respondedApi, false, 'Service Worker must pass /api/ requests straight to network');

        let respondedCdn = false;
        listeners.fetch({
            request: { method: 'GET', url: 'https://aac.saavncdn.com/111/song_320.mp4', headers: { has: () => false }, destination: 'audio', mode: 'cors' },
            respondWith: () => { respondedCdn = true; }
        });
        assert.strictEqual(respondedCdn, false, 'Service Worker must never intercept cross-origin audio CDN streams');
    });

    return { passed, failed };
}

if (require.main === module) {
    runPlaybackVibeTests().then(({ passed, failed }) => {
        console.log(`Playback & Vibe suite: ${passed} passed, ${failed} failed`);
        if (failed > 0) process.exit(1);
    });
}

module.exports = runPlaybackVibeTests;
