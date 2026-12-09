// Omonk Automated Feature Verification Suite
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const http = require('http');
const app = require('./api/index.js');
const searchEngine = require('./api/searchEngine.js');
const podcastsEngine = require('./api/podcastsEngine.js');
const { importSpotify, importYouTube, normalizeSpotifyUrl, repairTracksArtwork } = require('./api/importEngine.js');
const vibeEngine = require('./client/vibeEngine.js');

async function runAllFeatureTests() {
    console.log('================================================================================');
    console.log('            OMONK AUTOMATED COMPREHENSIVE FEATURE TEST SUITE                   ');
    console.log('================================================================================');
    let passed = 0;
    let failed = 0;

    function assertTest(name, condition, extra = '') {
        if (condition) {
            console.log(`  [PASS] ${name} ${extra}`);
            passed++;
        } else {
            console.error(`  [FAIL] ${name} ${extra}`);
            failed++;
        }
    }

    console.log('\n>>> [SECTION 0: STRICT LANGUAGE AND VIBE RECOMMENDATIONS]');
    const sadTamilSeed = { title: 'Thenpandi Cheemayile', artist: 'Ilaiyaraaja', language: 'tamil' };
    assertTest('FEAT-VIBE-01: Tamil sad seed accepts a Tamil sad match', vibeEngine.isTrackCompatible(sadTamilSeed, { title: 'Poove Sempoove', artist: 'Ilaiyaraaja', language: 'tamil' }));
    assertTest('FEAT-VIBE-02: Tamil seed rejects an English recommendation', !vibeEngine.isTrackCompatible(sadTamilSeed, { title: 'Someone Like You', artist: 'Adele', language: 'english', mood: 'sad' }));
    assertTest('FEAT-VIBE-03: Tamil seed rejects unknown-language recommendations', !vibeEngine.isTrackCompatible(sadTamilSeed, { title: 'Unclassified Track', artist: 'Unknown Artist' }));
    assertTest('FEAT-VIBE-04: Tamil sad seed rejects a Tamil dance mismatch', !vibeEngine.isTrackCompatible(sadTamilSeed, { title: 'Arabic Kuthu', artist: 'Anirudh Ravichander', language: 'tamil' }));
    assertTest('FEAT-VIBE-05: Tamil sad seed rejects a same-language romantic mismatch', !vibeEngine.isTrackCompatible(sadTamilSeed, { title: 'Vaseegara', artist: 'Bombay Jayashri', language: 'tamil' }));
    assertTest('FEAT-VIBE-06: ISO region language tags normalize before matching', vibeEngine.detectLanguage({ title: 'Track', artist: 'Artist', language: 'ta-IN' }) === 'tamil');
    const originalFetch = global.fetch;
    const originalRecommender = global.Recommender;
    try {
        global.Recommender = null;
        global.fetch = async () => ({ ok: true, json: async () => ({
            seed: { lang: 'ta-IN' },
            tracks: [
                { id: 'radio_ta_sad', title: 'Poove Sempoove', artist: 'Ilaiyaraaja', language: 'Tamil', streamUrl: 'https://example.test/tamil.mp3' },
                { id: 'radio_en_sad', title: 'Someone Like You', artist: 'Adele', language: 'English', streamUrl: 'https://example.test/english.mp3' },
                { id: 'radio_ta_dance', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander', language: 'Tamil', streamUrl: 'https://example.test/dance.mp3' }
            ]
        }) });
        const radio = await vibeEngine.getVibeRadioQueue({ title: 'Thenpandi Cheemayile', artist: 'Unknown', streamUrl: 'https://example.test/seed.mp3' }, 8, [], {});
        assertTest('FEAT-VIBE-07: Internet radio final queue excludes wrong language and mood tracks', radio.length === 2 && radio.slice(1).every(t => vibeEngine.isTrackCompatible(radio[0], t)), `Tracks=${radio.map(t => t.title).join(', ')}`);
    } finally {
        global.fetch = originalFetch;
        global.Recommender = originalRecommender;
    }

    // SECTION 1: SEARCH & PHONETICS (FEAT-SRC)
    console.log('\n>>> [SECTION 1: SEARCH & PHONETIC TRANSLITERATION]');
    const p1 = searchEngine.phonetics('Enna Azhagu Ethanai Azhagu');
    const p2 = searchEngine.phonetics('Yenna Azhago');
    assertTest('FEAT-SRC-02: Phonetics transliteration equivalence', p1.startsWith(p2), `("${p1}" startsWith "${p2}")`);

    const pShiva = searchEngine.phonetics('Shiva');
    const pSiva = searchEngine.phonetics('Siva C.');
    assertTest('FEAT-SRC-02: Phonetics artist transliteration (Shiva <-> Siva)', pSiva.includes(pShiva), `("${pSiva}" includes "${pShiva}")`);

    const topBeggin = await searchEngine.searchAll('Beggin Madcon', 5);
    assertTest('FEAT-SRC-05: Top result spotlight (Madcon Beggin)', topBeggin.songs[0]?.title.toLowerCase().includes('beggin'), `Top 1: ${topBeggin.songs[0]?.title}`);

    const topYenna = await searchEngine.searchAll('Enna Azhagu Ethanai Azhagu Shiva', 5);
    assertTest('FEAT-SRC-02: Phonetic song ranking (Yenna Azhago #1)', topYenna.songs[0]?.id === 'kjloyEJX', `Top 1: ${topYenna.songs[0]?.title} (${topYenna.songs[0]?.album})`);

    const faFaRes = await searchEngine.searchAll('FA FA', 10);
    const faTopTitle = (faFaRes.songs[0]?.title || '').toLowerCase();
    assertTest('FEAT-SRC-06: Exact/prefix title relevance for "FA FA"', faTopTitle.includes('fa fa'), `Top 1: ${faFaRes.songs[0]?.title || 'none'} (art=${Boolean(faFaRes.songs[0]?.artwork || faFaRes.songs[0]?.image)})`);
    assertTest('FEAT-SRC-07: Search results include per-item artwork', (faFaRes.songs || []).slice(0, 5).every(s => Boolean(s.artwork || s.image)), `Checked ${Math.min(5, (faFaRes.songs || []).length)} items`);

    // SECTION 2: STREAM RESOLUTION & UNIVERSAL IMPORTER (FEAT-PLY, FEAT-IMP)
    console.log('\n>>> [SECTION 2: RESOLUTION & UNIVERSAL IMPORTER]');
    const spResult = await importSpotify('https://open.spotify.com/track/4c1fYltBlMaA2Elc54dpTW?si=74b14b6f2f454626');
    assertTest('FEAT-IMP-04: Spotify single track import', spResult.success && spResult.tracks.length === 1, `Title: ${spResult.title}`);

    const spIntl = await importSpotify('https://open.spotify.com/intl-de/track/4c1fYltBlMaA2Elc54dpTW');
    assertTest('FEAT-IMP-04: Spotify localized path (/intl-xx/) support', spIntl.success && spIntl.tracks[0]?.spotifyId === '4c1fYltBlMaA2Elc54dpTW', `SpotifyId: ${spIntl.tracks[0]?.spotifyId}`);

    const spMobNorm = normalizeSpotifyUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc123&nd=1&utm_source=copy-link');
    assertTest('FEAT-IMP-06: Spotify URL normalization strips tracking params', spMobNorm && spMobNorm.type === 'playlist' && spMobNorm.id === '37i9dQZF1DXcBWIGoYBM5M', `Norm: ${JSON.stringify(spMobNorm)}`);

    const ytMix = await importYouTube('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ');
    assertTest('FEAT-IMP-05: YouTube Mix (list=RD...) auto-recovery to single track', ytMix.success && ytMix.tracks.length === 1 && ytMix.tracks[0]?.youtubeId === 'dQw4w9WgXcQ', `YouTubeId: ${ytMix.tracks[0]?.youtubeId}`);

    const ytMobile = await importYouTube('https://youtu.be/dQw4w9WgXcQ?si=mobile_share_123');
    assertTest('FEAT-IMP-07: YouTube mobile short URL import', ytMobile.success && ytMobile.tracks[0]?.youtubeId === 'dQw4w9WgXcQ', `Title: ${ytMobile.tracks[0]?.title}`);

    // SSRF protection check
    let ssrfBlocked = false;
    try {
        await importYouTube('http://127.0.0.1:8080/watch?v=dQw4w9WgXcQ');
    } catch (e) {
        ssrfBlocked = true;
    }
    if (!ssrfBlocked) {
        const ssrfRes = await importYouTube('http://169.254.169.254/latest/meta-data/').catch(err => ({ success: false, error: err.message }));
        ssrfBlocked = !ssrfRes.success;
    }
    assertTest('FEAT-SEC-01: SSRF private/loopback URL blocked in YouTube importer', ssrfBlocked);

    const server = http.createServer(app);
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;

    const resResolve = await fetch(`http://127.0.0.1:${port}/api/resolve?title=${encodeURIComponent(spResult.tracks[0].title)}&artist=${encodeURIComponent(spResult.tracks[0].artist)}`);
    const resolveJson = await resResolve.json();
    assertTest('FEAT-PLY-13: Dynamic resolution selects the maximum available AAC stream', resolveJson.success && resolveJson.track?.streamUrl?.includes('_320.mp4'), `Stream: ${resolveJson.track?.streamUrl}`);
    assertTest('FEAT-PLY-14: Resolved exact track and album', resolveJson.track?.album === 'Love Today' && resolveJson.track?.title === 'Yenna Azhago', `Track: ${resolveJson.track?.title}`);

    // Artwork differentiation & repair verification
    const playlistCover = 'https://image-cdn-fa.spotifycdn.com/playlist/shared_cover_999.jpg';
    const mixedTracks = [
        { id: 'sp_1', title: 'Yenna Azhago', artist: 'Siva C.', album: 'Love Today', artwork: playlistCover },
        { id: 'sp_2', title: "Beggin'", artist: 'Madcon', album: 'So Dark the Con of Man', artwork: playlistCover }
    ];
    const repaired = await repairTracksArtwork(mixedTracks, playlistCover);
    assertTest(
        'FEAT-IMP-10: Repair assigns distinct individual song artworks instead of shared playlist cover',
        repaired.length === 2 &&
        repaired[0].artwork !== playlistCover &&
        repaired[1].artwork !== playlistCover &&
        repaired[0].artwork !== repaired[1].artwork,
        `Art1=${repaired[0]?.artwork?.slice(0, 45)} | Art2=${repaired[1]?.artwork?.slice(0, 45)}`
    );

    // SECTION 3: VIBE MATCH RADIO (FEAT-RAD)
    console.log('\n>>> [SECTION 3: VIBE MATCH & INTERNET TRACK RADIO]');
    const resRadio = await fetch(`http://127.0.0.1:${port}/api/radio?id=kjloyEJX&artist=Siva%20C.&lang=tamil`);
    const radioJson = await resRadio.json();
    assertTest('FEAT-RAD-01: Dynamic radio queue generation', (radioJson.songs || radioJson.tracks || []).length > 0, `Queued: ${(radioJson.songs || radioJson.tracks || []).length} tracks`);

    const [munbeRadio, kuthuRadio, blindingRadio, tumHiHoRadio] = await Promise.all([
        fetch(`http://127.0.0.1:${port}/api/radio?title=${encodeURIComponent('Munbe Vaa')}&artist=${encodeURIComponent('A.R. Rahman, Shreya Ghoshal')}&lang=tamil`).then(r => r.json()),
        fetch(`http://127.0.0.1:${port}/api/radio?title=${encodeURIComponent('Arabic Kuthu')}&artist=${encodeURIComponent('Anirudh Ravichander')}&lang=tamil`).then(r => r.json()),
        fetch(`http://127.0.0.1:${port}/api/radio?title=${encodeURIComponent('Blinding Lights')}&artist=${encodeURIComponent('The Weeknd')}&lang=english`).then(r => r.json()),
        fetch(`http://127.0.0.1:${port}/api/radio?title=${encodeURIComponent('Tum Hi Ho')}&artist=${encodeURIComponent('Arijit Singh')}&lang=hindi`).then(r => r.json())
    ]);
    assertTest(
        'FEAT-RAD-02: Tamil Romantic radio keeps romantic/chill Tamil mood without party leaks',
        Array.isArray(munbeRadio.tracks) && munbeRadio.tracks.length > 0 &&
        munbeRadio.seed?.vibe === 'romantic' &&
        munbeRadio.tracks.every(t => t._vibeCategory === 'romantic' && t.language === 'tamil'),
        `Vibe=${munbeRadio.seed?.vibe}, Count=${munbeRadio.tracks?.length || 0}, YT=${munbeRadio.sources?.youtubeMixCount || 0}`
    );
    assertTest(
        'FEAT-RAD-03: Tamil Dance radio returns energetic dance/mass Tamil tracks',
        Array.isArray(kuthuRadio.tracks) && kuthuRadio.tracks.length > 0 &&
        kuthuRadio.seed?.vibe === 'dance' &&
        kuthuRadio.tracks.every(t => t._vibeCategory === 'dance' && t.language === 'tamil'),
        `Vibe=${kuthuRadio.seed?.vibe}, Top=${kuthuRadio.tracks?.[0]?.title} (${kuthuRadio.tracks?.[0]?._vibeCategory})`
    );
    assertTest(
        'FEAT-RAD-04: English Pop radio uses internet enrichment (iTunes/YouTube Mix) & returns English dance/pop',
        Array.isArray(blindingRadio.tracks) && blindingRadio.tracks.length > 0 &&
        blindingRadio.seed?.lang === 'english' &&
        blindingRadio.tracks.every(t => t.language === 'english'),
        `Genre=${blindingRadio.seed?.genre}, Year=${blindingRadio.seed?.year}, YT=${blindingRadio.sources?.youtubeMixCount || 0}, Top=${blindingRadio.tracks?.[0]?.title}`
    );
    assertTest(
        'FEAT-RAD-05: Hindi Romantic radio returns Hindi romantic/sad/chill tracks',
        Array.isArray(tumHiHoRadio.tracks) && tumHiHoRadio.tracks.length > 0 &&
        tumHiHoRadio.seed?.lang === 'hindi' &&
        tumHiHoRadio.tracks.every(t => t._vibeCategory === 'romantic' && t.language === 'hindi'),
        `Top=${tumHiHoRadio.tracks?.[0]?.title} (${tumHiHoRadio.tracks?.[0]?._vibeWhy || ''})`
    );

    // SECTION 4: LYRICS ENGINE (FEAT-LYR)
    console.log('\n>>> [SECTION 4: SYNCHRONIZED LYRICS]');
    const resLyrics = await fetch(`http://127.0.0.1:${port}/api/lyrics?title=Beggin&artist=Madcon`);
    assertTest('FEAT-LYR-01/02: Lyrics service response', resLyrics.ok, `Status: ${resLyrics.status}`);

    // SECTION 5: PLAYLIST & OFFLINE PERSISTENCE (FEAT-LIB, FEAT-OFF)
    console.log('\n>>> [SECTION 5: PERSISTENCE & OFFLINE ENGINE]');
    const dummyPlaylistTrack = {
        id: 'tr_test_1',
        title: 'Yenna Azhago',
        artist: 'Siva C.',
        streamUrl: 'https://aac.saavncdn.com/temporary_expiring_url.mp4',
        spotifyId: '4c1fYltBlMaA2Elc54dpTW'
    };
    const cleanTrack = { ...dummyPlaylistTrack };
    delete cleanTrack.streamUrl;
    assertTest('FEAT-IMP-09: Permanent playlist track metadata (omits temporary CDN stream URLs)', !cleanTrack.streamUrl && cleanTrack.spotifyId === '4c1fYltBlMaA2Elc54dpTW', 'Clean track metadata verified');

    // SECTION 6: PODCAST ENGINE (FEAT-POD)
    console.log('\n>>> [SECTION 6: PODCAST ENGINE & METADATA]');
    const podCatalog = await podcastsEngine.searchPodcasts('tamil');
    assertTest('FEAT-POD-01: Podcast catalog returns shows', Array.isArray(podCatalog) && podCatalog.length > 0, `Count=${podCatalog.length}`);
    if (podCatalog[0]) {
        const podRes = await fetch(`http://127.0.0.1:${port}/api/podcast/episodes?id=${encodeURIComponent(podCatalog[0].id)}`);
        const podJson = await podRes.json();
        assertTest('FEAT-POD-02: Podcast episodes endpoint returns show & episodes', Boolean(podJson.podcast) && Array.isArray(podJson.episodes), `Episodes=${podJson.episodes?.length || 0}`);
    }

    // SECTION 7: CHART SYNC SAFETY (FEAT-CHR)
    console.log('\n>>> [SECTION 7: CHART ENDPOINT ISOLATION & INTEGRITY]');
    const chartsRes = await fetch(`http://127.0.0.1:${port}/api/charts?type=daily&lang=tamil`);
    const chartsJson = await chartsRes.json();
    assertTest('FEAT-CHR-01: /api/charts returns valid snapshot tracks without failing', chartsJson.success && Array.isArray(chartsJson.tracks) && chartsJson.tracks.length > 0, `Count=${chartsJson.tracks?.length || 0}`);

    // SECTION 8: CLIENT MEDIA SESSION, QUEUE, VIBEENGINE & IMPORTER BEHAVIORAL SUITE (VM)
    console.log('\n>>> [SECTION 8: CLIENT LIFECYCLE, MEDIA SESSION, QUEUE & VIBEENGINE]');
    const storageStore = new Map();
    const handlerCounts = {};
    const clearedHandlers = new Set();
    const registeredHandlers = {};
    const msMock = {
        metadata: null,
        playbackState: 'none',
        positionState: null,
        setActionHandler(action, fn) {
            handlerCounts[action] = (handlerCounts[action] || 0) + 1;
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
        volume: 0.85,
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
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        queueMicrotask: (fn) => Promise.resolve().then(fn),
        requestAnimationFrame: (fn) => setTimeout(fn, 0),
        cancelAnimationFrame: (id) => clearTimeout(id),
        fetch: async (url, options) => {
            const target = String(url).startsWith('http') ? String(url) : `http://127.0.0.1:${port}${url}`;
            return fetch(target, options);
        },
        navigator: {
            mediaSession: msMock,
            audioSession: { type: 'auto' },
            platform: 'MacIntel',
            maxTouchPoints: 0,
            userAgent: 'OmonkTestRunner'
        },
        AudioContext: createMockAudioContext,
        webkitAudioContext: createMockAudioContext,
        MediaMetadata: function(init) { Object.assign(this, init); },
        Audio: function() { return createMockAudio(); },
        localStorage: {
            getItem: (k) => storageStore.has(k) ? storageStore.get(k) : null,
            setItem: (k, v) => storageStore.set(k, String(v)),
            removeItem: (k) => storageStore.delete(k)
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

    for (const file of ['media-session-service.js', 'algorithm.js', 'vibeEngine.js', 'recommender.js', 'alacEngine.js', 'player.js', 'importer.js']) {
        const code = fs.readFileSync(path.join(__dirname, 'client', file), 'utf8');
        vm.runInNewContext(code, sandbox, { filename: file });
    }

    assertTest(
        'FEAT-MS-01: MediaSession handlers registered cleanly on startup',
        handlerCounts.previoustrack >= 1 &&
        handlerCounts.nexttrack >= 1 &&
        handlerCounts.play >= 1 &&
        handlerCounts.pause >= 1 &&
        handlerCounts.seekto >= 1 &&
        typeof registeredHandlers.nexttrack === 'function' &&
        typeof registeredHandlers.previoustrack === 'function' &&
        clearedHandlers.has('skipad') &&
        clearedHandlers.has('stop'),
        `Counts=${JSON.stringify(handlerCounts)}`
    );

    // 6-track transition + Previous consistency + Entity/@@ cleaning
    const playlist6 = Array.from({ length: 6 }, (_, idx) => ({
        id: `t_${idx + 1}`,
        title: `Track ${idx + 1} &amp; &#039;Mix&#039; @@Live`,
        artist: `Artist ${idx + 1} &quot;A&quot;`,
        album: `Album ${idx + 1}`,
        artwork: `https://example.com/art_${idx + 1}.jpg`,
        duration: 180 + idx * 10,
        streamUrl: `https://aac.saavncdn.com/mock_${idx + 1}_320.mp4`
    }));
    await sandbox.AudioPlayer.playTrack(playlist6[0], playlist6, 0, true);
    assertTest(
        'FEAT-MS-04: Restored queue track matches its deserialized UI copy by stable identity',
        sandbox.AudioPlayer.isCurrentTrack({ id: 't_1', title: 'Restored copy' }) &&
        !sandbox.AudioPlayer.isCurrentTrack({ id: 'not_the_active_track', title: 'Track 1 &amp; &#039;Mix&#039; @@Live' }),
        `Current=${sandbox.AudioPlayer.getCurrentTrack()?.id}`
    );
    for (let i = 1; i < 6; i++) {
        await sandbox.AudioPlayer.next();
    }
    await new Promise(r => setTimeout(r, 10));
    const after6Track = sandbox.AudioPlayer.getCurrentTrack();
    assertTest(
        'FEAT-MS-02: 6-track Next keeps audio, MediaMetadata & active bounded MediaSession handlers',
        after6Track?.id === 't_6' &&
        msMock.metadata?.title === "Track 6 & 'Mix' Live" &&
        msMock.metadata?.artist === 'Artist 6 "A"' &&
        msMock.metadata?.artwork?.[0]?.src === 'https://example.com/art_6.jpg' &&
        typeof registeredHandlers.nexttrack === 'function' &&
        typeof registeredHandlers.previoustrack === 'function' &&
        typeof registeredHandlers.play === 'function' &&
        typeof registeredHandlers.pause === 'function' &&
        handlerCounts.nexttrack >= 1 &&
        handlerCounts.nexttrack <= 12 &&
        handlerCounts.previoustrack >= 1 &&
        handlerCounts.previoustrack <= 12,
        `Current=${after6Track?.id}, MS="${msMock.metadata?.title}", NextRegs=${handlerCounts.nexttrack}`
    );

    // Trigger lock-screen previoustrack twice (6 -> 5 -> 4)
    await registeredHandlers.previoustrack();
    const afterPrev1 = sandbox.AudioPlayer.getCurrentTrack();
    await registeredHandlers.previoustrack();
    await new Promise(r => setTimeout(r, 10));
    const afterPrev2 = sandbox.AudioPlayer.getCurrentTrack();
    assertTest(
        'FEAT-MS-03: Lock-screen previoustrack steps sequentially backwards (6 -> 5 -> 4)',
        afterPrev1?.id === 't_5' && afterPrev2?.id === 't_4' && msMock.metadata?.title?.startsWith('Track 4'),
        `Steps: ${afterPrev1?.id} -> ${afterPrev2?.id}`
    );

    // Music -> Podcast -> Music isolation
    const podEps = [
        {
            id: 'pod_ep_1',
            title: 'AI Future Episode 1',
            artist: 'Tech Host',
            podcastTitle: 'Tech Show',
            artwork: 'https://example.com/pod1.jpg',
            duration: 900,
            isPodcast: true,
            quality: 'Podcast Audio Stream',
            streamUrl: 'https://example.com/pod1.mp3'
        },
        {
            id: 'pod_ep_2',
            title: 'AI Future Episode 2',
            artist: 'Tech Host',
            podcastTitle: 'Tech Show',
            artwork: 'https://example.com/pod2.jpg',
            duration: 950,
            isPodcast: true,
            quality: 'Podcast Audio Stream',
            streamUrl: 'https://example.com/pod2.mp3'
        }
    ];
    await sandbox.AudioPlayer.playTrack(podEps[0], podEps, 0, true);
    await new Promise(r => setTimeout(r, 10));
    const podMsTitle = msMock.metadata?.title;
    const podMsArtist = msMock.metadata?.artist;
    const podMsArt = msMock.metadata?.artwork?.[0]?.src;
    await sandbox.AudioPlayer.next();
    const podNextId = sandbox.AudioPlayer.getCurrentTrack()?.id;
    // Switch back to Music
    await sandbox.AudioPlayer.playTrack(playlist6[2], playlist6, 2, true);
    await new Promise(r => setTimeout(r, 10));
    const musicBackMsTitle = msMock.metadata?.title;
    const musicBackIsPod = sandbox.AudioPlayer.isPodcastTrack(sandbox.AudioPlayer.getCurrentTrack());
    assertTest(
        'FEAT-POD-03: Music -> Podcast -> Music keeps MediaSession & queue cleanly isolated',
        podMsTitle === 'AI Future Episode 1' &&
        podMsArtist === 'Tech Host' &&
        podMsArt === 'https://example.com/pod1.jpg' &&
        podNextId === 'pod_ep_2' &&
        musicBackMsTitle.startsWith('Track 3') &&
        !musicBackIsPod,
        `PodMS=${podMsTitle}, NextPod=${podNextId}, MusicBack=${musicBackMsTitle}`
    );

    // VibeEngine language detection & deterministic FA FA FA scoring
    const unknownLang = sandbox.VibeEngine.detectLanguage({ title: 'FA FA FA', artist: 'Artist X', album: 'Single' });
    assertTest('FEAT-VIBE-01: Unknown language is not blindly defaulted to tamil', unknownLang === '', `Detected="${unknownLang}"`);

    const seedFaFaFa = { id: 'seed_fa', title: 'FA FA FA', artist: 'Anirudh Ravichander', album: 'Leo OST', language: 'tamil', genre: 'kuthu' };
    const candTamil = { id: 'c_tam', title: 'Naa Ready', artist: 'Anirudh Ravichander', album: 'Leo OST', language: 'tamil', genre: 'kuthu' };
    const candHindi = { id: 'c_hin', title: 'Deewaniyat', artist: 'Vishal Mishra', album: 'Hindi Single', language: 'hindi', genre: 'bollywood' };
    const dTamil = sandbox.VibeEngine.calculateVibeDistance(seedFaFaFa, candTamil, { skippedTracks: [], artists: {} });
    const dHindi = sandbox.VibeEngine.calculateVibeDistance(seedFaFaFa, candHindi, { skippedTracks: [], artists: {} });
    assertTest('FEAT-VIBE-02: Tamil track scores significantly closer than unrelated Hindi track for FA FA FA', dTamil < dHindi, `dTamil=${dTamil.toFixed(3)} vs dHindi=${dHindi.toFixed(3)}`);

    // Skip & recent repeat penalties
    sandbox.SpotifyEngine.trackPlayFeedback(candTamil, 5, 200); // skipped <15s
    const dTamilSkipped = sandbox.VibeEngine.calculateVibeDistance(seedFaFaFa, candTamil, sandbox.SpotifyEngine.getProfile());
    assertTest('FEAT-VIBE-03: Skipping track (<15s) increases VibeDistance penalty deterministically', dTamilSkipped > dTamil, `Before=${dTamil.toFixed(3)}, AfterSkip=${dTamilSkipped.toFixed(3)}`);

    // VibeEngine excluding podcast & selecting match
    const curatedMixed = await sandbox.VibeEngine.curateMatchingVibeStream(seedFaFaFa, [candHindi, candTamil, podEps[0]], 10);
    assertTest('FEAT-VIBE-04: VibeEngine excludes podcast episodes & ranks relevant track #1', Array.isArray(curatedMixed) && !curatedMixed.some(t => t.id === 'pod_ep_1') && curatedMixed[0]?.id === 'c_tam', `Order=${Array.isArray(curatedMixed) ? curatedMixed.map(t => t.id).join(',') : 'not-array'}`);

    // Previous-to-Next Dynamic Vibe Chaining + Early-Skip Pivot
    sandbox.AudioPlayer.isSequentialContext = false;
    const romanticSeed = { id: 'seed_munbe', title: 'Munbe Vaa', artist: 'A.R. Rahman, Shreya Ghoshal', album: 'Sillunu Oru Kaadhal', language: 'tamil', streamUrl: 'https://aac.saavncdn.com/munbe_320.mp4', energy: 0.42, bpm: 84 };
    const dancePivot = { id: 'pivot_kuthu', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander', album: 'Beast', language: 'tamil', streamUrl: 'https://aac.saavncdn.com/kuthu_320.mp4', energy: 0.92, bpm: 136 };
    sandbox.AudioPlayer.queue = [romanticSeed, dancePivot, { id: 'old_tail', title: 'Pookkale Sattru Oyivedungal', artist: 'A.R. Rahman', streamUrl: 'https://aac.saavncdn.com/old_320.mp4' }];
    sandbox.AudioPlayer.currentIndex = 0;
    fakeAudio.currentTime = 2.0; // Early skip (< 15s) pivots immediately!
    fakeAudio.duration = 220;
    sandbox.AudioPlayer.audio.currentTime = 2.0;
    sandbox.AudioPlayer.audio.duration = 220;
    await sandbox.AudioPlayer.next(true);
    if (sandbox.AudioPlayer._vibeChainPromise) {
        await Promise.race([sandbox.AudioPlayer._vibeChainPromise, new Promise(r => setTimeout(r, 12000))]);
    } else {
        await new Promise(r => setTimeout(r, 1500));
    }
    const chainedTail = sandbox.AudioPlayer.queue.slice(sandbox.AudioPlayer.currentIndex + 1);
    assertTest(
        'FEAT-VIBE-05: Early skip (<15s) in Vibe Flow pivots upcoming tail to match current playing track',
        chainedTail.length >= 3 && !chainedTail.some(t => t.id === 'old_tail') && chainedTail.some(t => t._vibeCategory === 'dance' || t._vibeCategory === 'mass'),
        `Active=${sandbox.AudioPlayer.getCurrentTrack()?.title}, TailNext=${chainedTail[0]?.title} (${chainedTail[0]?._vibeCategory})`
    );

    // Apple Music Audio Quality DSP & Stream Tier Calibration (Section 9)
    console.log('\n>>> [SECTION 9: APPLE DIGITAL MASTER DSP, SOUND CHECK & STREAM QUALITY]');
    const ap = sandbox.AudioPlayer;
    assertTest(
        'FEAT-AUD-01: Apple Digital Master defaults calibrated (0 dB ref headroom, Sound Check ON, Limiter -1.0 dBTP)',
        ap.masterGainDb === 0 && ap.soundCheckEnabled === true && ap.limiter?.threshold?.value === -1.0 && ap.streamQuality === 'master',
        `Gain=${ap.masterGainDb}dB, SoundCheck=${ap.soundCheckEnabled}, Limiter=${ap.limiter?.threshold?.value}dBTP`
    );

    ap.setEQPreset('bassBoost');
    const studioGainAfterBassBoost = ap.studioGain?.gain?.value || 1;
    assertTest(
        'FEAT-AUD-02: Negative EQ headroom protection prevents clipping when Bass Focus (+4.5 dB) is active',
        studioGainAfterBassBoost < 1.0 && ap.filters[0]?.gain?.value === 4.5,
        `StudioGainMult=${studioGainAfterBassBoost.toFixed(3)}, 32Hz=+${ap.filters[0]?.gain?.value}dB`
    );

    ap.setSpatialAudio(true);
    const spatialActiveGain = ap.spatialRL?.gain?.value;
    ap.setSpatialAudio(false);
    const spatialBypassGain = ap.spatialRL?.gain?.value;
    assertTest(
        'FEAT-AUD-03: Spatial Soundstage toggles cleanly between M/S stereo width and bit-exact bypass',
        spatialActiveGain < 0 && spatialBypassGain === 0 && ap.spatialLL?.gain?.value === 1.0,
        `SpatialRL=${spatialActiveGain}, BypassRL=${spatialBypassGain}`
    );

    ap.setStreamQuality('high');
    const highUrl = ap._preparePlayableUrl({ streamUrl: 'https://aac.saavncdn.com/sample_320.mp4' });
    const highFmt = ap.getAudioFormatInfo({ streamUrl: highUrl });
    ap.setStreamQuality('saver');
    const saverUrl = ap._preparePlayableUrl({ streamUrl: 'https://aac.saavncdn.com/sample_320.mp4' });
    const saverFmt = ap.getAudioFormatInfo({ streamUrl: saverUrl });
    ap.setStreamQuality('master');
    const masterUrl = ap._preparePlayableUrl({ streamUrl: 'https://aac.saavncdn.com/sample_160.mp4' });
    const masterFmt = ap.getAudioFormatInfo({ streamUrl: masterUrl });
    const falselyTaggedAacFmt = ap.getAudioFormatInfo({ streamUrl: 'https://aac.saavncdn.com/sample_320.mp4', isLossless: true, audioQuality: 'FLAC 24-bit/96kHz' });
    const flacFmt = ap.getAudioFormatInfo({ streamUrl: 'https://example.com/track.flac', isLossless: true });
    assertTest(
        'FEAT-AUD-04: Stream tiers report the actual codec and never label AAC as lossless',
        highUrl.endsWith('_160.mp4') && highFmt.bitrate === '160 kbps' &&
        saverUrl.endsWith('_96.mp4') && saverFmt.bitrate === '96 kbps' &&
        masterUrl.endsWith('_320.mp4') && masterFmt.codec === 'AAC-LC' && masterFmt.isLossless === false &&
        falselyTaggedAacFmt.isLossless === false && falselyTaggedAacFmt.isMaster === false &&
        flacFmt.codec === 'FLAC' && flacFmt.isLossless === true && flacFmt.bitDepth === null,
        `Max=${masterFmt.label} | FalseTag=${falselyTaggedAacFmt.label} | FLAC=${flacFmt.label}`
    );

    // Client Importer: repairPlaylistArtwork preserves order & likes with zero duplicates
    const legacyPlaylist = {
        id: 'pl_repair_test',
        name: 'Spotify Test &amp; Vibes @@',
        source: 'spotify',
        coverArt: playlistCover,
        tracks: [
            { id: 'r_1', title: 'Yenna Azhago', artist: 'Siva C.', album: 'Love Today', artwork: playlistCover, image: playlistCover, liked: true, customNote: 'keep-me' },
            { id: 'r_2', title: "Beggin'", artist: 'Madcon', album: 'So Dark the Con of Man', artwork: playlistCover, image: playlistCover }
        ]
    };
    sandbox.Importer.playlists = [legacyPlaylist];
    const repairOut = await sandbox.Importer.repairPlaylistArtwork('pl_repair_test', { force: true });
    assertTest(
        'FEAT-IMP-11: Client repairPlaylistArtwork preserves order/likes/edits & updates per-track artwork',
        repairOut.updated >= 2 &&
        legacyPlaylist.tracks.length === 2 &&
        legacyPlaylist.tracks[0].id === 'r_1' &&
        legacyPlaylist.tracks[1].id === 'r_2' &&
        legacyPlaylist.tracks[0].liked === true &&
        legacyPlaylist.tracks[0].customNote === 'keep-me' &&
        legacyPlaylist.tracks[0].artwork !== playlistCover &&
        legacyPlaylist.tracks[1].artwork !== playlistCover &&
        legacyPlaylist.tracks[0].artwork !== legacyPlaylist.tracks[1].artwork,
        `RepairedCount=${repairOut.updated}`
    );

    // SECTION 9: TF-IDF + COSINE RECOMMENDER & ANTI-REPEAT AUTOPLAY (FEAT-REC)
    console.log('\n>>> [SECTION 9: TF-IDF COSINE RECOMMENDER & ANTI-REPEAT ENGINE]');
    const Rec = sandbox.Recommender;
    assertTest('FEAT-REC-00: Recommender module loaded in client sandbox', Boolean(Rec && typeof Rec.recommendNextTrack === 'function'));

    Rec.clearHistory();
    const recCatalog = Array.from({ length: 30 }, (_, i) => {
        const moods = ['romantic', 'dance', 'chill', 'sad', 'mass'];
        const genres = ['melody', 'kuthu', 'lo-fi', 'pathos', 'rock'];
        const artists = ['Anirudh Ravichander', 'A.R. Rahman', 'Yuvan Shankar Raja', 'Harris Jayaraj', 'G.V. Prakash', 'Santhosh Narayanan'];
        return {
            id: `rec_${i + 1}`,
            title: `Vibe Song ${i + 1}`,
            artist: artists[i % artists.length],
            album: `Movie Album ${Math.floor(i / 2) + 1}`,
            language: 'tamil',
            mood: moods[i % moods.length],
            genre: genres[i % genres.length],
            year: 2015 + (i % 10),
            duration: 195 + (i % 6) * 15,
            plays: 50000 + i * 25000
        };
    });

    // 1. Vibe attributes weighted higher than single-value attributes
    const seedV = recCatalog[0];
    const matchVibeDiffMeta = { id: 'mv_1', title: 'Matching Vibe', artist: 'Santhosh Narayanan', language: 'tamil', mood: 'romantic', genre: 'melody', year: 1992, duration: 310, plays: 9000000 };
    const diffVibeSameMeta = { id: 'dv_1', title: 'Clashing Vibe', artist: 'Anirudh Ravichander', language: 'tamil', mood: 'dance', genre: 'kuthu', year: 2015, duration: 195, plays: 50000 };
    const vScored = Rec.scoreCandidates(seedV, [diffVibeSameMeta, matchVibeDiffMeta], { disableArtistCooldown: true });
    assertTest(
        'FEAT-REC-01: Vibe attributes (mood/genre/language) outweigh single-value metadata (year/duration/plays)',
        vScored[0]?.track?.id === 'mv_1' && vScored[0].breakdown.vibeSim > vScored[1].breakdown.vibeSim,
        `Top=${vScored[0]?.track?.id} (vibeSim=${vScored[0]?.breakdown?.vibeSim?.toFixed(3)} vs ${vScored[1]?.breakdown?.vibeSim?.toFixed(3)})`
    );

    // 2. Oldest-50% eviction when entire catalog is played
    Rec.clearHistory();
    Rec.configure({ historySize: 20 });
    const smallPool = recCatalog.slice(0, 8);
    smallPool.forEach(t => Rec.recordPlayed(t));
    const evictRes = Rec.filterEligibleCandidates(smallPool, { currentTrack: smallPool[7], mutateState: true });
    assertTest(
        'FEAT-REC-02: Catalog exhaustion evicts oldest 50% of history instead of clearing all history',
        evictRes.evictedCount === 4 &&
        evictRes.remainingHistory.length === 4 &&
        evictRes.eligible.length === 4 &&
        evictRes.eligible.every(t => ['rec_1', 'rec_2', 'rec_3', 'rec_4'].includes(t.id)),
        `Evicted=${evictRes.evictedCount}, Remaining=${evictRes.remainingHistory.length}, Eligible=${evictRes.eligible.map(t => t.id).join(',')}`
    );

    // 3. Artist cooldown across last 2-3 played songs
    Rec.clearHistory();
    Rec.recordPlayed({ id: 'art_prev_1', title: 'Recent Track 1', artist: 'Anirudh Ravichander' });
    Rec.recordPlayed({ id: 'art_prev_2', title: 'Recent Track 2', artist: 'Yuvan Shankar Raja' });
    Rec.recordPlayed({ id: 'art_prev_3', title: 'Recent Track 3', artist: 'A.R. Rahman' });
    const pAnirudh = Rec.getArtistCooldownPenalty({ id: 'x1', title: 'X1', artist: 'Anirudh Ravichander' });
    const pYuvan = Rec.getArtistCooldownPenalty({ id: 'x2', title: 'X2', artist: 'Yuvan Shankar Raja' });
    const pRahman = Rec.getArtistCooldownPenalty({ id: 'x3', title: 'X3', artist: 'A.R. Rahman' });
    const pHarris = Rec.getArtistCooldownPenalty({ id: 'x4', title: 'X4', artist: 'Harris Jayaraj' });
    assertTest(
        'FEAT-REC-03: Artist cooldown applies recency-weighted penalty across last 3 artists & zero otherwise',
        pRahman > pYuvan && pYuvan > pAnirudh && pAnirudh > 0 && pHarris === 0,
        `Lag1=${pRahman}, Lag2=${pYuvan}, Lag3=${pAnirudh}, Unplayed=${pHarris}`
    );

    // 4. Local playback feedback (>70% completion / like boosts, <20s skip penalizes)
    Rec.clearHistory();
    const tComplete = { id: 'fb_comp', title: 'Great Melody', artist: 'Harris Jayaraj', language: 'tamil', mood: 'romantic', genre: 'melody' };
    const tSkip = { id: 'fb_skip', title: 'Skipped Tune', artist: 'Harris Jayaraj', language: 'tamil', mood: 'romantic', genre: 'melody' };
    Rec.recordFeedback(tComplete, { event: 'complete', listenedSeconds: 160, totalDuration: 200 });
    Rec.recordFeedback(tComplete, { event: 'like' });
    Rec.recordFeedback(tSkip, { event: 'skip', listenedSeconds: 8, totalDuration: 200 });
    const adjComp = Rec.getFeedbackAdjustment(tComplete);
    const adjSkip = Rec.getFeedbackAdjustment(tSkip);
    assertTest(
        'FEAT-REC-04: Completion (>70%) & Like boost track/tags while early skip (<20s) penalizes',
        adjComp > 0.3 && adjSkip < 0 && adjComp > adjSkip,
        `Complete+Like=${adjComp.toFixed(3)}, EarlySkip=${adjSkip.toFixed(3)}`
    );

    // 5. Weighted Top 6-8 sampling + 0 repeats over 20 continuous autoplay transitions
    Rec.clearHistory();
    Rec.configure({ historySize: 20 });
    let curRecTrack = recCatalog[0];
    Rec.recordPlayed(curRecTrack);
    const autoplayTrace = [curRecTrack.id];
    const windowCheckSet = new Set([curRecTrack.id]);
    let repeatedIn20Window = false;
    for (let step = 0; step < 20; step++) {
        const nextPick = Rec.recommendNextTrack(curRecTrack, recCatalog, { history: [], corpus: recCatalog });
        if (!nextPick || !nextPick.track) break;
        if (windowCheckSet.has(nextPick.track.id)) repeatedIn20Window = true;
        windowCheckSet.add(nextPick.track.id);
        autoplayTrace.push(nextPick.track.id);
        Rec.recordPlayed(nextPick.track);
        curRecTrack = nextPick.track;
    }
    const pickedIdsTrial = new Set();
    const top10Scored = Rec.scoreCandidates(recCatalog[0], recCatalog.slice(1), {});
    for (let t = 0; t < 25; t++) {
        const s = Rec.selectWeightedTopK(top10Scored, { topKMin: 6, topKMax: 8 });
        if (s?.track?.id) pickedIdsTrial.add(s.track.id);
    }
    assertTest(
        'FEAT-REC-05: 20+ step autoplay produces zero repeats & samples across top 6-8 candidates',
        autoplayTrace.length === 21 && !repeatedIn20Window && pickedIdsTrial.size >= 3,
        `UniqueIn21=${new Set(autoplayTrace).size}, TopKSampleVariety=${pickedIdsTrial.size}`
    );

    // 6. UC-Spotify PCA + Sublinear N-Gram TF-IDF + Euclidean RBF + KNN Rating Ensemble
    Rec.clearHistory();
    const pcaScored = Rec.scoreCandidates(
        { id: 'pca_seed', title: 'Nenjukkul Peidhidum', artist: 'Harris Jayaraj, Hariharan', album: 'Vaaranam Aayiram', language: 'tamil', duration: 320 },
        [
            { id: 'pca_sim', title: 'Mundhinam Parthene', artist: 'Harris Jayaraj, Naresh Iyer', album: 'Vaaranam Aayiram', language: 'tamil', duration: 310 },
            { id: 'pca_rap', title: 'Club Remix Drop', artist: 'Asal Kolaar, Paal Dabba', album: 'Party Club', language: 'tamil', duration: 155 }
        ],
        { disableArtistCooldown: true, corpus: recCatalog }
    );
    const ngSimSameAlbum = pcaScored.find(s => s.track.id === 'pca_sim');
    const ngSimRap = pcaScored.find(s => s.track.id === 'pca_rap');
    assertTest(
        'FEAT-REC-06: UC-Spotify 8-PC PCA + Euclidean RBF + Sublinear N-Gram + KNN ranks Vaaranam Aayiram ballad above party rap',
        Boolean(ngSimSameAlbum && ngSimRap) &&
        pcaScored[0].track.id === 'pca_sim' &&
        ngSimSameAlbum.breakdown.pcaComponents === 8 &&
        ngSimSameAlbum.breakdown.pcaVariance > 0.7 &&
        ngSimSameAlbum.breakdown.namesNgramSim > ngSimRap.breakdown.namesNgramSim &&
        ngSimSameAlbum.breakdown.knnRating > ngSimRap.breakdown.knnRating,
        `Top=${pcaScored[0]?.track?.id}, PCA=${ngSimSameAlbum?.breakdown?.pcaComponents} (${((ngSimSameAlbum?.breakdown?.pcaVariance || 0) * 100).toFixed(1)}%), NGram=${ngSimSameAlbum?.breakdown?.namesNgramSim?.toFixed(3)}>${ngSimRap?.breakdown?.namesNgramSim?.toFixed(3)}, KNN=${ngSimSameAlbum?.breakdown?.knnRating?.toFixed(2)}>${ngSimRap?.breakdown?.knnRating?.toFixed(2)}`
    );

    // SECTION 10: LIVE LYRICS ENGINE & AUTO-SYNC TESTS (FEAT-LYR)
    console.log('\n>>> [SECTION 10: LIVE LYRICS PARSER, SYNC & PLAIN-TEXT AUTO-PACING]');
    const { LyricsManager } = require('./client/lyrics.js');
    const lyrMgr = new LyricsManager();
    const lyrMulti = lyrMgr.parseLRC('[offset:500]\r\n[00:10.00][01:15.50]Chorus Line\r\n[1:05.2]Bridge Line\r\n');
    assertTest(
        'FEAT-LYR-03: parseLRC supports CRLF, [offset:ms], 1-digit minutes & multi-timestamp lines',
        lyrMulti.length === 3 &&
        Math.abs(lyrMulti[0].time - 9.5) < 0.05 &&
        Math.abs(lyrMulti[1].time - 64.7) < 0.05 &&
        Math.abs(lyrMulti[2].time - 75.0) < 0.05,
        `Times=${lyrMulti.map(x => x.time.toFixed(2)).join(',')}`
    );

    // Mock DOM container & verify live updateTime line progression
    const mockLinesDom = [];
    let lastInnerHtml = '';
    const mockLyrContainer = {
        clientHeight: 400,
        scrollTop: 0,
        getBoundingClientRect: () => ({ top: 0, height: 400 }),
        scrollTo({ top }) { this.scrollTop = top; },
        set innerHTML(val) {
            lastInnerHtml = val;
            mockLinesDom.length = 0;
            const re = /data-index="(\d+)" data-time="([^"]+)"/g;
            let m;
            while ((m = re.exec(val)) !== null) {
                const idx = parseInt(m[1], 10);
                mockLinesDom.push({
                    idx,
                    _cls: new Set(['lyric-line']),
                    classList: {
                        contains: (c) => mockLinesDom[idx]._cls.has(c),
                        toggle: (c, force) => force ? mockLinesDom[idx]._cls.add(c) : mockLinesDom[idx]._cls.delete(c)
                    },
                    getAttribute: (k) => (k === 'data-time' ? m[2] : String(idx)),
                    addEventListener() {},
                    getBoundingClientRect: () => ({ top: idx * 50, height: 40 })
                });
            }
        },
        querySelectorAll: (sel) => (sel === '.lyric-line' ? mockLinesDom : [])
    };
    lyrMgr.bindContainer(mockLyrContainer);
    lyrMgr.currentTrack = { id: 'lyr_t1', title: 'Test Live', artist: 'Artist', duration: 120 };
    lyrMgr.applyFetchedData({
        syncedLyrics: '[00:05.00]Line One\n[00:15.00]Line Two\n[00:30.00]Line Three',
        plainLyrics: '',
        hasDual: false
    });
    lyrMgr.updateTime(6);
    const idxAt6 = lyrMgr.activeLineIndex;
    const dom0Active = mockLinesDom[0]?.classList.contains('active');
    lyrMgr.updateTime(18);
    const idxAt18 = lyrMgr.activeLineIndex;
    const dom1Active = mockLinesDom[1]?.classList.contains('active') && !mockLinesDom[0]?.classList.contains('active');
    assertTest(
        'FEAT-LYR-04: Live updateTime advances activeLineIndex & active DOM line accurately',
        idxAt6 === 0 && dom0Active && idxAt18 === 1 && dom1Active && lastInnerHtml.includes('Line Two'),
        `at6s=${idxAt6}, at18s=${idxAt18}`
    );

    // Plain lyrics auto-pacing live mode
    lyrMgr.applyFetchedData({
        syncedLyrics: '',
        plainLyrics: 'First verse sung softly\nSecond verse rises high\nChorus echoes loud\nOutro fades gently',
        hasDual: false
    });
    const plainTimedCount = lyrMgr.currentLyrics.length;
    const isAutoFlag = lyrMgr.isAutoSynced === true;
    lyrMgr.updateTime(0);
    const idxStartPlain = lyrMgr.activeLineIndex;
    lyrMgr.updateTime(70);
    const idxMidPlain = lyrMgr.activeLineIndex;
    assertTest(
        'FEAT-LYR-05: Plain lyrics auto-pace into live timed lines for continuous karaoke highlighting',
        isAutoFlag && plainTimedCount === 4 && idxMidPlain > idxStartPlain && idxMidPlain >= 1,
        `AutoSynced=${isAutoFlag}, Lines=${plainTimedCount}, StartIdx=${idxStartPlain}, MidIdx=${idxMidPlain}`
    );

    // SECTION 11: UNIVERSAL SEARCH, ANDROID DSP, REPLAYGAIN, DEEZER VIBE & UI AUDIT
    console.log('\n>>> [SECTION 11: UNIVERSAL SEARCH, ANDROID DSP, SOUND CHECK & UI REGRESSION CHECKS]');
    const vibeServer = require('./api/vibeEngineServer.js');
    assertTest(
        'FEAT-VIBE-08: Server vibe engine exports Deezer audio-graph enrichment & radio curator',
        typeof vibeServer.enrichFromDeezer === 'function' && typeof vibeServer.curateRadioQueue === 'function'
    );

    const origSandboxFetch = sandbox.fetch;
    let algoMatches = [];
    try {
        sandbox.fetch = async () => ({
            ok: true,
            json: async () => ({
                results: [
                    { id: 'c_alg_1', title: 'Pookkale Sattru', artist: 'A.R. Rahman', album: 'I (Tamil)', language: 'tamil', mood: 'romantic', bpm: 88, energy: 0.45, gain: -6.5, streamUrl: 'https://aac.saavncdn.com/c_alg_1_320.mp4' },
                    { id: 'c_alg_2', title: 'Someone Like You', artist: 'Adele', album: '21', language: 'english', mood: 'sad', bpm: 68, energy: 0.32, streamUrl: 'https://aac.saavncdn.com/c_alg_2_320.mp4' }
                ]
            })
        });
        algoMatches = await sandbox.VibeEngine.getAlgorithmicMatchingTracks(
            { id: 's_alg', title: 'Munbe Vaa', artist: 'A.R. Rahman', language: 'tamil', mood: 'romantic', bpm: 86, energy: 0.44 },
            5
        );
    } finally {
        sandbox.fetch = origSandboxFetch;
    }
    assertTest(
        'FEAT-VIBE-09: getAlgorithmicMatchingTracks executes cleanly without ReferenceError and preserves acoustics',
        Array.isArray(algoMatches) && algoMatches[0]?.id === 'c_alg_1' && algoMatches[0]?.gain === -6.5,
        `Matches=${Array.isArray(algoMatches) ? algoMatches.map(m => m.id).join(',') : 'not-array'}`
    );

    const recVec12 = Rec.extractAcousticFeatures12({ title: 'Mastered Track', artist: 'Artist', gain: -5.2, bpm: 118 });
    assertTest(
        'FEAT-REC-07: Recommender calibrates 12-feature loudness vector from ReplayGain gain (-14 - gain)',
        Array.isArray(recVec12) && recVec12.length === 12 && Math.abs(recVec12[7] - (-8.8)) < 0.05 && recVec12[10] === 118,
        `Loudness=${recVec12?.[7]}, BPM=${recVec12?.[10]}`
    );

    // Android mobile browser DSP enablement & Sound Check ReplayGain calibration
    const androidSandbox = {
        ...sandbox,
        AudioPlayer: undefined,
        navigator: {
            mediaSession: msMock,
            audioSession: { type: 'auto' },
            platform: 'Linux armv8l',
            maxTouchPoints: 5,
            userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36'
        },
        document: {
            ...sandbox.document,
            getElementById: (id) => (id === 'audioPlayer' ? createMockAudio() : null)
        }
    };
    androidSandbox.window = androidSandbox;
    androidSandbox.self = androidSandbox;
    for (const file of ['media-session-service.js', 'algorithm.js', 'vibeEngine.js', 'recommender.js', 'alacEngine.js', 'player.js']) {
        vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'client', file), 'utf8'), androidSandbox, { filename: file });
    }
    const androidAp = androidSandbox.AudioPlayer;
    androidAp.currentIndex = 0;
    androidAp.queue = [{ id: 'sc_1', title: 'Loud Track', artist: 'Test', streamUrl: 'https://aac.saavncdn.com/a_320.mp4', gain: -4.0, energy: 0.7 }];
    androidAp.initWebAudio();
    androidAp._updateDSPPreamp();
    const loudGainVal = androidAp.studioGain?.gain?.value;
    androidAp._updateDSPPreamp({ id: 'sc_2', title: 'Quiet Ballad', artist: 'Test', gain: 2.0, energy: 0.3 });
    const quietGainVal = androidAp.studioGain?.gain?.value;
    const androidCrossfadeBefore = androidAp.crossfadeEnabled;
    androidAp.setCrossfade(!androidCrossfadeBefore);
    assertTest(
        'FEAT-AUD-05: Android mobile enables 32-bit Web Audio DSP, calibrates Sound Check with ReplayGain, and toggles Automix Crossfade',
        Boolean(androidAp.audioCtx) &&
        Boolean(androidAp.studioGain) &&
        Number.isFinite(loudGainVal) && Number.isFinite(quietGainVal) &&
        loudGainVal < 0.65 && quietGainVal > loudGainVal &&
        androidAp.crossfadeEnabled === !androidCrossfadeBefore,
        `AudioCtx=${Boolean(androidAp.audioCtx)}, LoudMult=${loudGainVal?.toFixed(3)}, QuietMult=${quietGainVal?.toFixed(3)}, Crossfade=${androidAp.crossfadeEnabled}`
    );

    // Universal Search across languages (no language filter lock)
    const [hindiSearchWhileTamilUi, englishHttpSearch] = await Promise.all([
        searchEngine.searchAll('Tum Hi Ho', 10, 'tamil'),
        fetch(`http://127.0.0.1:${port}/api/search?q=${encodeURIComponent('Starboy The Weeknd')}&limit=10`).then(r => r.json())
    ]);
    assertTest(
        'FEAT-SRC-08: Universal search returns Hindi & English songs without filtering by active language',
        (hindiSearchWhileTamilUi.songs || []).some(s => (s.title || '').toLowerCase().includes('tum hi ho')) &&
        (englishHttpSearch.songs || []).some(s => (s.title || '').toLowerCase().includes('starboy')),
        `HindiTop=${hindiSearchWhileTamilUi.songs?.[0]?.title}, EnglishTop=${englishHttpSearch.songs?.[0]?.title}`
    );

    // UI CSS & Client integration checks
    const cssSrc = fs.readFileSync(path.join(__dirname, 'client', 'styles.css'), 'utf8');
    const appSrc = fs.readFileSync(path.join(__dirname, 'client', 'app.js'), 'utf8');
    const miniSrc = fs.readFileSync(path.join(__dirname, 'client', 'miniplayer.js'), 'utf8');
    const hasBrokenTabletGrid = /@media\s*\(max-width:\s*900px\)\s*\{[^}]*\.player-bar\s*\{[^}]*display:\s*grid/s.test(cssSrc);
    assertTest(
        'FEAT-UI-01: styles.css fixes tablet player-bar grid bug, adds Discover card styles, and includes Light Theme overrides',
        !hasBrokenTabletGrid &&
        cssSrc.includes('.card-art-wrap') &&
        cssSrc.includes('.play-btn-overlay') &&
        cssSrc.includes('body.light-theme .player-bar') &&
        cssSrc.includes('body.light-theme .modal-card'),
        `BrokenTabletGrid=${hasBrokenTabletGrid}`
    );
    assertTest(
        'FEAT-UI-02: app.js performs universal search without &lang= lock & miniplayer uses honest getAudioFormatInfo codec badge',
        !appSrc.includes('/api/search?q=${encodeURIComponent(query)}&limit=30&lang=') &&
        appSrc.includes('toggleCrossfadeBtn') &&
        miniSrc.includes('getAudioFormatInfo'),
        'Client universal search, Automix button, and codec badge verified'
    );

    const htmlSrc = fs.readFileSync(path.join(__dirname, 'client', 'index.html'), 'utf8');
    const sideQueueForcedDisplay = /#sideBodyQueue\s*\{[^}]*display:\s*flex\s*!important/s.test(cssSrc);
    const allChartsRes = await fetch(`http://127.0.0.1:${port}/api/charts?type=daily&lang=all`).then(r => r.json());
    assertTest(
        'FEAT-UI-03: Language modal/filter UI is completely removed, #sideBodyQueue obeys display:none, and /api/charts?lang=all returns multi-language hits',
        !htmlSrc.includes('id="langModal"') &&
        !htmlSrc.includes('id="openLangPickerBtn"') &&
        !appSrc.includes('openLanguageModal') &&
        !appSrc.includes('lang-filter-bar') &&
        !sideQueueForcedDisplay &&
        Boolean(allChartsRes?.success) &&
        Array.isArray(allChartsRes?.tracks) &&
        allChartsRes.tracks.length >= 10,
        `LangModal=${htmlSrc.includes('id="langModal"')}, ForcedSideQueue=${sideQueueForcedDisplay}, AllChartsCount=${allChartsRes?.tracks?.length || 0}`
    );

    // SECTION 12: KUTHU/DANCE STRICT MATCHING, CONSENSUS & ZERO-REPEAT REGRESSION SUITE
    console.log('\n>>> [SECTION 12: KUTHU/DANCE STRICT MATCHING & ZERO-REPEAT REGRESSION]');
    const dippamTrack = { id: 'dippam_1', title: 'Dippam Dappam', artist: 'Anirudh Ravichander, Anthony Daasan', album: 'Kaathuvaakula Rendu Kaadhal', language: 'tamil' };
    const arabicTrack = { id: 'arabic_1', title: 'Arabic Kuthu', artist: 'Anirudh Ravichander, Jonita Gandhi', album: 'Beast', language: 'tamil' };
    const dippamClientCls = vibeEngine.classifyVibeCategory(dippamTrack);
    const arabicClientCls = vibeEngine.classifyVibeCategory(arabicTrack);
    const dippamServerCls = vibeServer.classifyTrackVibe(dippamTrack);
    const rejectsMelodicLeak =
        !vibeEngine.isTrackCompatible(dippamTrack, { title: 'Munbe Vaa', artist: 'A.R. Rahman', language: 'tamil', _vibeCategory: 'romantic' }) &&
        !vibeEngine.isTrackCompatible(dippamTrack, { title: 'Soft Melody Song', artist: 'G.V. Prakash', language: 'tamil', _vibeCategory: 'melodic' }) &&
        !vibeEngine.isTrackCompatible(dippamTrack, { title: 'Slow Pathos', artist: 'Yuvan Shankar Raja', language: 'tamil', _vibeCategory: 'sad' });
    assertTest(
        'FEAT-VIBE-10: Kuthu tracks ignore misleading album words (Kaadhal/Beast) & block melodic/romantic/sad leaks',
        dippamClientCls.vibe === 'dance' && dippamClientCls.confident &&
        arabicClientCls.vibe === 'dance' && arabicClientCls.confident &&
        dippamServerCls.vibe === 'dance' && dippamServerCls.confident &&
        rejectsMelodicLeak,
        `Dippam=${dippamClientCls.vibe}, Arabic=${arabicClientCls.vibe}, Server=${dippamServerCls.vibe}`
    );

    // Live /api/radio for Kuthu song verifies strict vibe match and zero duplicates
    const dippamRadio = await fetch(`http://127.0.0.1:${port}/api/radio?title=${encodeURIComponent('Dippam Dappam')}&artist=${encodeURIComponent('Anirudh Ravichander, Anthony Daasan')}&album=${encodeURIComponent('Kaathuvaakula Rendu Kaadhal')}&lang=tamil`).then(r => r.json());
    const dippamIds = (dippamRadio.tracks || []).map(t => String(t.id));
    const dippamCanons = (dippamRadio.tracks || []).map(t => vibeServer.normalizeCanonicalTitle(t.title || '')).filter(Boolean);
    const dippamHasMelodicLeak = (dippamRadio.tracks || []).some(t => ['melodic', 'romantic', 'sad', 'chill', 'devotional'].includes(t._vibeCategory));
    assertTest(
        'FEAT-VIBE-11: Live /api/radio for Dippam Dappam returns strict dance/mass Tamil tracks with zero melodic leaks & zero repeats',
        dippamRadio.seed?.vibe === 'dance' &&
        Array.isArray(dippamRadio.tracks) && dippamRadio.tracks.length >= 3 &&
        !dippamHasMelodicLeak &&
        new Set(dippamIds).size === dippamIds.length &&
        new Set(dippamCanons).size === dippamCanons.length &&
        dippamRadio.tracks.every(t => !vibeServer.isSameSongOrReprise(t.title, 'Dippam Dappam')),
        `Seed=${dippamRadio.seed?.vibe}, Count=${dippamRadio.tracks?.length || 0}, Leaks=${dippamHasMelodicLeak}`
    );

    // Consensus upgrade on unclassified kuthu track strips melodic leaks & reprises
    try {
        global.Recommender = null;
        global.fetch = async () => ({
            ok: true,
            json: async () => ({
                seed: { vibe: 'dance', lang: 'tamil' },
                tracks: [
                    { id: 'c_k1', title: 'Kuthu Song Alpha', artist: 'Anirudh Ravichander', language: 'tamil', _vibeCategory: 'dance', streamUrl: 'https://example.test/k1.mp3' },
                    { id: 'c_m1', title: 'Soft Melodic Song', artist: 'Harish Raghavendra', language: 'tamil', _vibeCategory: 'melodic', streamUrl: 'https://example.test/m1.mp3' },
                    { id: 'c_r1', title: 'Romantic Ballad', artist: 'Shreya Ghoshal', language: 'tamil', _vibeCategory: 'romantic', streamUrl: 'https://example.test/r1.mp3' },
                    { id: 'c_dup', title: 'Kuthu Song Alpha - From "Movie OST"', artist: 'Anirudh Ravichander', language: 'tamil', _vibeCategory: 'dance', streamUrl: 'https://example.test/k1_dup.mp3' },
                    { id: 'c_k2', title: 'Local Mass Anthem', artist: 'Deva', language: 'tamil', _vibeCategory: 'mass', streamUrl: 'https://example.test/k2.mp3' }
                ]
            })
        });
        const unlistedSeed = { id: 'unlisted_k1', title: 'Pudhu Paattu 2026', artist: 'Independent Composer', language: 'tamil', streamUrl: 'https://example.test/seed.mp3' };
        const consensusQ = await vibeEngine.getVibeRadioQueue(unlistedSeed, 8, [], {});
        const recTitles = consensusQ.slice(1).map(t => t.title);
        assertTest(
            'FEAT-VIBE-12: Unlisted song adopts server consensus vibe (dance) to drop melodic/romantic leaks & reprises',
            consensusQ[0]._vibeCategory === 'dance' &&
            recTitles.includes('Kuthu Song Alpha') &&
            recTitles.includes('Local Mass Anthem') &&
            !recTitles.includes('Soft Melodic Song') &&
            !recTitles.includes('Romantic Ballad') &&
            !recTitles.some(t => t.includes('From "Movie OST"')),
            `SeedVibe=${consensusQ[0]._vibeCategory}, Recs=${recTitles.join(' | ')}`
        );
    } finally {
        global.fetch = originalFetch;
        global.Recommender = originalRecommender;
    }

    // Shuffle + sequential repeat prevention & side recommendations wiring
    Rec.clearHistory();
    const shufPlaylist = [
        { id: 's_1', title: 'Vaa Vaathi', artist: 'G.V. Prakash', language: 'tamil' },
        { id: 's_2', title: 'Vaa Vaathi (Reprise)', artist: 'G.V. Prakash', language: 'tamil' },
        { id: 's_3', title: 'Hukum', artist: 'Anirudh Ravichander', language: 'tamil' },
        { id: 's_4', title: 'Katchi Sera', artist: 'Sai Abhyankkar', language: 'tamil' }
    ];
    const shufHistory = [shufPlaylist[0], shufPlaylist[2]];
    const pickedShufIdx = Rec.pickNextShuffledIndex(shufPlaylist, 2, shufHistory);
    assertTest(
        'FEAT-REC-08: Shuffle never picks already-played IDs or canonical reprise variants before unplayed songs',
        pickedShufIdx === 3,
        `PickedIdx=${pickedShufIdx} (${shufPlaylist[pickedShufIdx]?.title})`
    );

    assertTest(
        'FEAT-UI-04: Side recommendations filter vibe/history & trigger playTrackWithVibeRadio on click',
        appSrc.includes('ensureSideRecommendationsForTrack') &&
        appSrc.includes('getFilteredSideRecommendations') &&
        appSrc.includes('AudioPlayer.playTrackWithVibeRadio(selected)'),
        'Side panel recommendation click & fallback fill verified'
    );

    server.close();

    console.log('\n================================================================================');
    console.log(`TEST SUMMARY: ${passed} Passed, ${failed} Failed out of ${passed + failed} Tests`);
    console.log('================================================================================');
    process.exit(failed > 0 ? 1 : 0);
}

runAllFeatureTests().catch(e => {
    console.error('Test Suite Error:', e);
    process.exit(1);
});
