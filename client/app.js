const DEFAULT_NATIVE_API_ORIGIN = 'https://omonk-gold.vercel.app';
const IS_NATIVE_CAPACITOR = typeof window !== 'undefined' && Boolean(
    (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:' ||
    (window.location.protocol === 'https:' && window.location.hostname === 'localhost' && !window.location.port)
);
const GLOBAL_API_PREFIX = (typeof window !== 'undefined' && (
    window.location.hostname.includes('catalystserverless') ||
    window.location.hostname.includes('zohocatalyst') ||
    window.location.pathname.startsWith('/app')
)) ? '/server/music_api' : (IS_NATIVE_CAPACITOR ? ((window.OMONK_API_ORIGIN || localStorage.getItem('omonk_api_origin') || DEFAULT_NATIVE_API_ORIGIN).trim().replace(/\/$/, '') || DEFAULT_NATIVE_API_ORIGIN) : '');
if (typeof window !== 'undefined' && !window.API_PREFIX) {
    window.API_PREFIX = GLOBAL_API_PREFIX;
}
/**
 * Main Application Controller & View Manager
 * Handles startup language modal, chart views, Artist Wise exploration,
 * smart discovery mixes, offline mode, universal playlist import, and player bindings.
 */

document.addEventListener('DOMContentLoaded', async () => {
    // Platform shell detection: iPhone Dynamic Island vs Android Material Shell
    (function initPlatformShell() {
        try {
            const params = new URLSearchParams(window.location.search || '');
            const override = (params.get('platform') || '').toLowerCase();
            const ua = navigator.userAgent || '';
            const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
            const isIPhone = override === 'iphone' || override === 'ios' || (override !== 'android' && isIOS);
            document.body.classList.toggle('platform-iphone', isIPhone);
            document.body.classList.toggle('platform-android', !isIPhone);
            if (IS_NATIVE_CAPACITOR) document.body.classList.add('native-capacitor');
            if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) {
                document.body.classList.add('pwa-standalone');
            }
            const updateClock = () => {
                if (document.hidden) return;
                const now = new Date();
                const hh = String(now.getHours()).padStart(2, '0');
                const mm = String(now.getMinutes()).padStart(2, '0');
                const str = hh + ':' + mm;
                const aEl = document.getElementById('androidStatusTime');
                const iEl = document.getElementById('iphoneStatusTime');
                if (aEl) aEl.textContent = str;
                if (iEl) iEl.textContent = str;
            };
            updateClock();
            setInterval(updateClock, 30000);
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) updateClock();
            });
        } catch (e) {}
    })();

    // Delegated capture-phase image fallback handler (avoids inline onerror XSS vectors)
    document.addEventListener('error', (e) => {
        const img = e.target;
        if (img && img.tagName === 'IMG' && img.dataset && img.dataset.fallbackSrc && img.dataset.fallbackApplied !== '1') {
            img.dataset.fallbackApplied = '1';
            img.src = img.dataset.fallbackSrc;
        }
    }, true);
    const unlockAudioOnce = () => {
        if (window.AudioPlayer && typeof window.AudioPlayer.unlockAudioSession === 'function') {
            window.AudioPlayer.unlockAudioSession();
        }
    };
    document.addEventListener('pointerdown', unlockAudioOnce, { once: true });
    document.addEventListener('touchstart', unlockAudioOnce, { once: true });
    document.addEventListener('click', unlockAudioOnce, { once: true });

    const nativePlayback = window.OmonkNativePlayback;
    if (nativePlayback?.addListener) {
        nativePlayback.addListener('transport', ({ action, position }) => {
            const player = window.AudioPlayer;
            if (!player) return;
            if (action === 'play') player.resumeFromLockScreen();
            else if (action === 'pause') player.audio.pause();
            else if (action === 'nexttrack') player.next(true);
            else if (action === 'previoustrack') player.prev();
            else if (action === 'seekto' && Number.isFinite(position)) player.audio.currentTime = position;
            else if (action === 'seekbackward') player.audio.currentTime = Math.max(0, (player.audio.currentTime || 0) - 10);
            else if (action === 'seekforward') {
                const duration = player.audio.duration;
                const target = (player.audio.currentTime || 0) + 10;
                player.audio.currentTime = Number.isFinite(duration) && duration > 0 ? Math.min(duration, target) : target;
            }
        });
    }

    // State
    let currentView = 'home';
    const isCatalyst = typeof window !== 'undefined' && (
        window.location.hostname.includes('catalystserverless') ||
        window.location.hostname.includes('zohocatalyst') ||
        window.location.pathname.startsWith('/app')
    );
    const API_PREFIX = window.API_PREFIX || GLOBAL_API_PREFIX || (isCatalyst ? '/server/music_api' : '');

    // Official Curated Latest Tamil Playlist (Kollywood Fresh Hits)
    const LATEST_TAMIL_PLAYLIST = {
        id: 'playlist_latest_tamil',
        name: 'Latest Tamil',
        title: 'Latest Tamil',
        description: 'New Music from Kollywood. Cover : Scene',
        artwork: 'assets/foryou_latest_tamil.jpg',
        source: 'Curated',
        saves: '769,220 saves',
        subtitle: '• 769,220 saves • 29 songs, about 1 hr 45 min',
        tracks: [{"id": "eeLpuDnn", "title": "Aeroplane (From \"Scene\")", "artist": "Sushin Shyam, Gana Bala, Rajpriyan", "album": "Aeroplane (From \"Scene\")", "duration": 147, "artwork": "https://c.saavncdn.com/015/Aeroplane-From-Scene-Tamil-2026-20261019143000-500x500.webp", "streamUrl": "https://aac.saavncdn.com/015/7f38ea6655598be6edc35426cbfd4dd3_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "3-acMgK2", "title": "One Name", "artist": "Anirudh Ravichander, Super Subu", "album": "Jailer 2 (Original Motion Picture Soundtrack)", "duration": 204, "artwork": "https://c.saavncdn.com/823/Jailer-2-Original-Motion-Picture-Soundtrack-Tamil-2026-20260930120445-500x500.webp", "streamUrl": "https://aac.saavncdn.com/823/e0ee24866ba7667e842e3921cef70898_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "jlBMldVu", "title": "Veezha Veera (From \"OM Chapter 1: Udhiram  - The Blood Wood\") [Tamil]", "artist": "Sai Abhyankkar, Tippu, Arun Srinivasan", "album": "Veezha Veera (From \"OM Chapter 1: Udhiram  - The Blood Wood\") [Tamil]", "duration": 236, "artwork": "https://c.saavncdn.com/696/Veezha-Veera-From-OM-Chapter-1-Udhiram-The-Blood-Wood-Tamil-Tamil-2026-20261019161818-500x500.webp", "streamUrl": "https://aac.saavncdn.com/696/33b63dd76847575d76550d30dcc97bf5_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "QPN4enIh", "title": "Roddy Theme (From \"Jailer 2\")", "artist": "Anirudh Ravichander", "album": "Roddy Theme (From \"Jailer 2\")", "duration": 111, "artwork": "https://c.saavncdn.com/814/Roddy-Theme-From-Jailer-2-English-2026-20261026153326-500x500.webp", "streamUrl": "https://aac.saavncdn.com/814/f59d8170c451747e2d1fb7012a44aa12_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "_2RB0JMK", "title": "Killin' 'em (From \"Scene\")", "artist": "Sushin Shyam, Yung Raja", "album": "Killin' 'em (From \"Scene\")", "duration": 94, "artwork": "https://c.saavncdn.com/519/Killin-em-From-Scene-Tamil-2026-20261023143441-500x500.webp", "streamUrl": "https://aac.saavncdn.com/519/f9721d25e2990f95a70e2b025364f603_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "P5pjB99X", "title": "Radhimaa (From \"Think Indie\")", "artist": "Sai Abhyankkar, Nargis Teji, Asma Teji, Vivek", "album": "Radhimaa (From \"Think Indie\")", "duration": 259, "artwork": "https://c.saavncdn.com/877/Radhimaa-From-Think-Indie-Tamil-2026-20260827192132-500x500.webp", "streamUrl": "https://aac.saavncdn.com/877/875e41134def3f76517ce29ea7819fc8_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "8Ut61Xbl", "title": "Muthumani", "artist": "Ilaiyaraaja, Shweta Mohan", "album": "Dorothy", "duration": 299, "artwork": "https://c.saavncdn.com/566/Dorothy-Tamil-2026-20260924170112-500x500.webp", "streamUrl": "https://aac.saavncdn.com/566/2e08dc08212f69e5c9503e10befb76ec_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "I6jncR_O", "title": "Manasilaayo", "artist": "Anirudh Ravichander, Malaysia Vasudevan, Deepthi Suresh, Yugendran Vasudevan", "album": "Vettaiyan", "duration": 235, "artwork": "https://c.saavncdn.com/803/Vettaiyan-Original-Motion-Picture-Soundtrack-Tamil-2024-20241014154253-500x500.webp", "streamUrl": "https://aac.saavncdn.com/803/54aa7ee23bad8894b04c1250a64a2f0a_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2024"}, {"id": "9e4p_Byj", "title": "Hunter Vantaar", "artist": "Arivu, Anirudh Ravichander, Siddharth Basrur", "album": "Vettaiyan", "duration": 192, "artwork": "https://c.saavncdn.com/803/Vettaiyan-Original-Motion-Picture-Soundtrack-Tamil-2024-20241014154253-500x500.webp", "streamUrl": "https://aac.saavncdn.com/803/6fb743e4593b69786449d88e4ab2fd52_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2024"}, {"id": "F_fgk0mb", "title": "Katchi Sera (From \"Think Indie\")", "artist": "Sai Abhyankkar", "album": "Katchi Sera (From \"Think Indie\")", "duration": 181, "artwork": "https://c.saavncdn.com/118/Katchi-Sera-From-Think-Indie-Tamil-2024-20251026074526-500x500.webp", "streamUrl": "https://aac.saavncdn.com/118/3456f4e5990e8fb33d7af6678aca034a_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2024"}, {"id": "GUURlhr1", "title": "Aasa Kooda (From \"Think Indie\")", "artist": "Sai Abhyankkar, Sai Smriti", "album": "Aasa Kooda (From \"Think Indie\")", "duration": 215, "artwork": "https://c.saavncdn.com/772/Aasa-Kooda-From-Think-Indie-Tamil-2024-20251026074529-500x500.webp", "streamUrl": "https://aac.saavncdn.com/772/6cb3205b2579e7ade889bd6898d9f2b6_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2024"}, {"id": "ARocYrI8", "title": "Golden Sparrow (From \"Nilavuku En Mel Ennadi Kobam\")", "artist": "Arivu, G.V. Prakash Kumar, Dhanush, Sublahshini", "album": "Nilavuku En Mel Ennadi Kobam", "duration": 230, "artwork": "https://c.saavncdn.com/289/Nilavuku-En-Mel-Ennadi-Kobam-Tamil-2025-20250329114015-500x500.webp", "streamUrl": "https://aac.saavncdn.com/289/8ec59389bffc0aa2760bb1f0a28c4335_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2025"}, {"id": "f3Z9Vohz", "title": "Whistle Podu", "artist": "Vijay, Yuvan Shankar Raja", "album": "The Greatest Of All Time - (Tamil)", "duration": 281, "artwork": "https://c.saavncdn.com/829/The-Greatest-Of-All-Time-Tamil-Tamil-2024-20240903191033-500x500.webp", "streamUrl": "https://aac.saavncdn.com/829/8a829e03099a158056751615cc6abe91_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2024"}, {"id": "Eq9r0qaR", "title": "Spark", "artist": "Yuvan Shankar Raja, Kunal Ganjawala, Vrusha Balu", "album": "Thalapathy Is The G.O.A.T.", "duration": 250, "artwork": "https://c.saavncdn.com/368/Thalapathy-Is-The-G-O-A-T-Hindi-2024-20240903191004-500x500.webp", "streamUrl": "https://aac.saavncdn.com/368/1e16116d4e3bc2c8afb4cdee84098df0_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2024"}, {"id": "ueQZvApR", "title": "Chuttamalle (From \"Devara Part 1\")", "artist": "Ramajogayya Sastry, Anirudh Ravichander, Shilpa Rao", "album": "Summer Hot Romatic Waves", "duration": 222, "artwork": "https://c.saavncdn.com/814/Summer-Hot-Romatic-Waves-Telugu-2026-20260601162119-500x500.webp", "streamUrl": "https://aac.saavncdn.com/814/8816aa4082d1bf261fd3c3a4533a2898_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "m0Yt29rq", "title": "Fear Song - Telugu", "artist": "Anirudh Ravichander, Ramajogayya Sastry", "album": "Devara Part 1 - Telugu", "duration": 195, "artwork": "https://c.saavncdn.com/313/Devara-Part-1-Telugu-Telugu-2024-20240926171010-500x500.webp", "streamUrl": "https://aac.saavncdn.com/313/1178c7b2a16c3fd32ec5cd002b5a1ce0_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2024"}, {"id": "ppLvWu5j", "title": "Daavudi - Tamil", "artist": "Anirudh Ravichander, Nakash Aziz, Ramya Behara, Vignesh Shivan", "album": "Devara Part 1 - Tamil", "duration": 229, "artwork": "https://c.saavncdn.com/320/Devara-Part-1-Tamil-Tamil-2024-20240926171017-500x500.webp", "streamUrl": "https://aac.saavncdn.com/320/4b07070e6497b98c1ad06d41b5e8a660_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2024"}, {"id": "8eDySiJ4", "title": "Aura 10/10", "artist": "Hiphop Tamizha, Thamizh Aadhavan", "album": "Meesaya Murukku 2", "duration": 129, "artwork": "https://c.saavncdn.com/465/Meesaya-Murukku-2-Tamil-2026-20261006074032-500x500.webp", "streamUrl": "https://aac.saavncdn.com/465/0dab8140497bcd87f6027038b4e6e845_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "3h6F8ui8", "title": "Ala Bolelo (From \"Jailer 2\")", "artist": "Anirudh Ravichander, Arunraja Kamaraj", "album": "Ala Bolelo (From \"Jailer 2\")", "duration": 240, "artwork": "https://c.saavncdn.com/557/Ala-Bolelo-From-Jailer-2-Tamil-2026-20260821084843-500x500.jpg", "streamUrl": "https://aac.saavncdn.com/557/20ee77a20e37c568c827f1596ffa959c_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "doLSyMPY", "title": "God Mode", "artist": "Vishnu Edavan, Sai Abhyankkar, Gana Muthu", "album": "Karuppu (Original Motion Picture Soundtrack)", "duration": 240, "artwork": "https://c.saavncdn.com/875/Karuppu-Original-Motion-Picture-Soundtrack-Tamil-2026-20260525175054-500x500.webp", "streamUrl": "https://aac.saavncdn.com/875/2d69eb1a53ea417189579d6b6bb49cac_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "bCFj0zxr", "title": "Singari", "artist": "Sai Abhyankkar, Pradeep Ranganathan, Sai Smriti", "album": "Dude (Original Motion Picture Soundtrack)", "duration": 208, "artwork": "https://c.saavncdn.com/880/Dude-Original-Motion-Picture-Soundtrack-Tamil-2025-20251026215849-500x500.webp", "streamUrl": "https://aac.saavncdn.com/880/406e3c98463b86838c93d401e42ae77f_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2025"}, {"id": "Ck1V-H4b", "title": "Raga of Revenge (From \"DC\")", "artist": "Anirudh Ravichander", "album": "Raga of Revenge (From \"DC\")", "duration": 131, "artwork": "https://c.saavncdn.com/484/Raga-of-Revenge-From-DC-Tamil-2026-20260515180436-500x500.webp", "streamUrl": "https://aac.saavncdn.com/484/a9c48c692e7df5c85f75f5e674a8f187_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "hv1H8MG_", "title": "Pavazha Malli (From \"Think Indie\")", "artist": "Vivek, Sai Abhyankkar, Shruti Haasan", "album": "Pavazha Malli (From \"Think Indie\")", "duration": 252, "artwork": "https://c.saavncdn.com/984/Pavazha-Malli-From-Think-Indie-Tamil-2026-20260303084345-500x500.webp", "streamUrl": "https://aac.saavncdn.com/984/268f6efa6f609759153dfe361e5a77ea_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "_C23SgA9", "title": "Putaapu Gang", "artist": "Anirudh Ravichander, Thamizh Aadhavan", "album": "Jailer 2 (Original Motion Picture Soundtrack)", "duration": 160, "artwork": "https://c.saavncdn.com/823/Jailer-2-Original-Motion-Picture-Soundtrack-Tamil-2026-20260930120445-500x500.webp", "streamUrl": "https://aac.saavncdn.com/823/89adda910a2d35d0d1b7010e776e8cc8_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "Y7vfRRec", "title": "Raavana Mavandaa", "artist": "Anirudh Ravichander, Vivek", "album": "Jana Nayagan - Tamil", "duration": 107, "artwork": "https://c.saavncdn.com/810/Jana-Nayagan-Tamil-Tamil-2026-20260722221103-500x500.webp", "streamUrl": "https://aac.saavncdn.com/810/e43103d1a6db1ba294b9bae5e0bb5154_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "BRxC-X9m", "title": "Goindhamma (From \"Meesaya Murukku 2\")", "artist": "Hiphop Tamizha, Kaushik Krish, Gana Vinoth, Gana Ulagam Dharani, Gana Sudhakar", "album": "Goindhamma (From \"Meesaya Murukku 2\")", "duration": 192, "artwork": "https://c.saavncdn.com/684/Goindhamma-From-Meesaya-Murukku-2-Tamil-2026-20260518093512-500x500.webp", "streamUrl": "https://aac.saavncdn.com/684/2e08354b358bd7a7fa4ec6954b153924_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "JPJ6pL-U", "title": "Bindaas", "artist": "Deepthi Suresh, Anirudh Ravichander, Super Subu", "album": "Jailer 2 (Original Motion Picture Soundtrack)", "duration": 254, "artwork": "https://c.saavncdn.com/823/Jailer-2-Original-Motion-Picture-Soundtrack-Tamil-2026-20260930120445-500x500.webp", "streamUrl": "https://aac.saavncdn.com/823/907c2a0ab161d13cd109b7990507a6b8_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "JEb42pqO", "title": "Verappa - Extended", "artist": "Arun Srinivasan, Sai Abhyankkar, Arivu", "album": "Karuppu (Original Motion Picture Soundtrack)", "duration": 260, "artwork": "https://c.saavncdn.com/875/Karuppu-Original-Motion-Picture-Soundtrack-Tamil-2026-20260525175054-500x500.webp", "streamUrl": "https://aac.saavncdn.com/875/b71a1454ff6390f6c5bea9a611c40c7e_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}, {"id": "_giyfEgV", "title": "Naanga Naalu Peru", "artist": "Asal Kolaar, Arun Srinivasan, Sai Abhyankkar, Silambarasan Tr", "album": "Karuppu (Original Motion Picture Soundtrack)", "duration": 197, "artwork": "https://c.saavncdn.com/875/Karuppu-Original-Motion-Picture-Soundtrack-Tamil-2026-20260525175054-500x500.webp", "streamUrl": "https://aac.saavncdn.com/875/0c00dc46475212a69c1a602e532993f4_320.mp4", "audioQuality": "FLAC 24-bit/96kHz", "source": "Lossless Master", "year": "2026"}]
    };
    window.LATEST_TAMIL_PLAYLIST = LATEST_TAMIL_PLAYLIST;
    LATEST_TAMIL_PLAYLIST.tracks = (LATEST_TAMIL_PLAYLIST.tracks || []).map(t => ({
        ...t,
        language: t.language || 'tamil'
    }));

    let previousViewBeforeSearch = 'home';
    const availableLanguages = [];
    let selectedLanguages = [];
    window.selectedLanguages = selectedLanguages;

    function getActiveLanguage() {
        return 'all';
    }
    window.getActiveLanguage = getActiveLanguage;
    let currentChartType = 'daily'; // 'daily' | 'weekly' | 'monthly'
    let currentChartLang = 'all';
    let currentArtistLang = 'all';
    let likedTrackIds = new Set();
    let likedTracksMap = new Map();
    window.likedTrackIds = likedTrackIds;

    function getLikedKey() {
        return (window.ProfileManager && window.ProfileManager.getStorageKey) 
            ? window.ProfileManager.getStorageKey('liked_tracks_ids') 
            : 'liked_tracks_ids';
    }
    function getLikedDataKey() {
        return (window.ProfileManager && window.ProfileManager.getStorageKey) 
            ? window.ProfileManager.getStorageKey('liked_tracks_data') 
            : 'liked_tracks_data';
    }
    async function loadLikedTracks() {
        const key = getLikedKey();
        const dataKey = getLikedDataKey();
        const rawIds = localStorage.getItem(key);
        const rawData = localStorage.getItem(dataKey);
        const hasCanonicalStorage = rawIds !== null || rawData !== null;
        let stored = rawIds !== null ? rawIds : (localStorage.getItem('liked_tracks_ids') || '[]');
        let storedData = rawData !== null ? rawData : (localStorage.getItem('liked_tracks_data') || '[]');
        try {
            const parsedIds = JSON.parse(stored);
            likedTrackIds = new Set(Array.isArray(parsedIds) ? parsedIds.map(id => String(id)) : []);
        } catch(e) {
            likedTrackIds = new Set();
        }
        window.likedTrackIds = likedTrackIds;
        try {
            const arr = JSON.parse(storedData);
            likedTracksMap = new Map();
            if (Array.isArray(arr)) {
                for (const t of arr) {
                    if (t && t.id) {
                        likedTracksMap.set(String(t.id), t);
                        likedTrackIds.add(String(t.id));
                    }
                }
            }
        } catch(e) {
            likedTracksMap = new Map();
        }

        // IndexedDB sync: recover only when localStorage has no canonical key yet; otherwise keep IndexedDB synced to localStorage
        if (typeof window !== 'undefined' && window.OfflineEngine && typeof window.OfflineEngine.getLikedTracksFromDB === 'function') {
            try {
                if (!hasCanonicalStorage && likedTracksMap.size === 0) {
                    const dbTracks = await window.OfflineEngine.getLikedTracksFromDB();
                    if (Array.isArray(dbTracks) && dbTracks.length > 0) {
                        for (const t of dbTracks) {
                            if (t && t.id) {
                                likedTrackIds.add(String(t.id));
                                likedTracksMap.set(String(t.id), t);
                            }
                        }
                    }
                } else if (typeof window.OfflineEngine.replaceLikedTracksInDB === 'function') {
                    await window.OfflineEngine.replaceLikedTracksInDB(Array.from(likedTracksMap.values()));
                } else {
                    for (const t of likedTracksMap.values()) {
                        window.OfflineEngine.saveLikedTrackToDB(t).catch(() => {});
                    }
                }
            } catch (e) {}
        }
    }

    function saveLikedTracks() {
        const key = getLikedKey();
        const dataKey = getLikedDataKey();
        try {
            localStorage.setItem(key, JSON.stringify(Array.from(likedTrackIds)));
            const cleanList = Array.from(likedTracksMap.values()).map(t => {
                const c = { ...t };
                delete c.streamUrl;
                return c;
            });
            localStorage.setItem(dataKey, JSON.stringify(cleanList));
        } catch (e) {}
    }

    function updateLikeButtonsState(track) {
        if (!track || !track.id) return;
        const tid = String(track.id);
        const isLiked = likedTrackIds.has(tid);
        const cur = AudioPlayer.getCurrentTrack();
        if (cur && String(cur.id) === tid && playerLikeBtn) {
            playerLikeBtn.textContent = isLiked ? '❤️' : '🤍';
            playerLikeBtn.classList.toggle('liked', isLiked);
        }
        const sideBtn = document.getElementById('sideNowLikeBtn');
        if (sideBtn && cur && String(cur.id) === tid) {
            sideBtn.innerHTML = isLiked ? '❤️' : '🤍';
            sideBtn.classList.toggle('active', isLiked);
        }
        const rows = document.querySelectorAll(`.track-row[data-track-id="${tid}"] [data-action="like"]`);
        rows.forEach(btn => {
            btn.textContent = isLiked ? '❤️' : '🤍';
            btn.classList.toggle('liked', isLiked);
        });
    }

    window.addEventListener('likes-updated', (e) => {
        const { trackId, isLiked } = e.detail || {};
        if (!trackId) return;
        const tid = String(trackId);
        const cur = AudioPlayer.getCurrentTrack();
        if (cur && String(cur.id) === tid) {
            if (playerLikeBtn) {
                playerLikeBtn.textContent = isLiked ? '❤️' : '🤍';
                playerLikeBtn.classList.toggle('liked', isLiked);
            }
            const sideBtn = document.getElementById('sideNowLikeBtn');
            if (sideBtn) {
                sideBtn.innerHTML = isLiked ? '❤️' : '🤍';
                sideBtn.classList.toggle('active', isLiked);
            }
        }
        const rows = document.querySelectorAll(`.track-row[data-track-id="${tid}"] [data-action="like"]`);
        rows.forEach(btn => {
            btn.textContent = isLiked ? '❤️' : '🤍';
            btn.classList.toggle('liked', isLiked);
        });
    });

    function toggleTrackLiked(track) {
        if (!track || !track.id) return false;
        const tid = String(track.id);
        const wasLiked = likedTrackIds.has(tid);
        if (wasLiked) {
            likedTrackIds.delete(tid);
            likedTracksMap.delete(tid);
            if (window.OfflineEngine && window.OfflineEngine.removeLikedTrackFromDB) {
                window.OfflineEngine.removeLikedTrackFromDB(tid).catch(() => {});
            }
            if (window.SpotifyEngine && window.SpotifyEngine.trackLiked) {
                SpotifyEngine.trackLiked(track, false);
            } else if (window.Recommender && window.Recommender.recordFeedback) {
                window.Recommender.recordFeedback(track, { event: 'unlike' });
            }
            showToast(`Removed from Liked Songs: ${track.title}`, '🤍');
        } else {
            likedTrackIds.add(tid);
            const cleanTrack = {
                id: tid,
                title: track.title || 'Untitled',
                artist: (track.artist && track.artist !== 'undefined') ? track.artist : (track.primaryArtist || 'Unknown Artist'),
                album: track.album || '',
                artwork: track.artwork || track.image || '',
                image: track.image || track.artwork || '',
                duration: track.duration || 210,
                spotifyId: track.spotifyId || '',
                youtubeId: track.youtubeId || '',
                quality: track.quality || '320 kbps AAC',
                likedAt: Date.now()
            };
            likedTracksMap.set(tid, cleanTrack);
            if (window.OfflineEngine && window.OfflineEngine.saveLikedTrackToDB) {
                window.OfflineEngine.saveLikedTrackToDB(cleanTrack).catch(() => {});
            }
            if (window.SpotifyEngine && window.SpotifyEngine.trackLiked) {
                SpotifyEngine.trackLiked(track, true);
            } else if (window.Recommender && window.Recommender.recordFeedback) {
                window.Recommender.recordFeedback(track, { event: 'like' });
            }
            showToast(`Added to Liked Songs: ${track.title}`, '❤️');
        }
        saveLikedTracks();
        updateLikeButtonsState(track);
        window.dispatchEvent(new CustomEvent('likes-updated', {
            detail: { trackId: tid, track, isLiked: !wasLiked }
        }));
        return !wasLiked;
    }

    function dislikeTrack(track, { blockArtist = false } = {}) {
        if (!track || (!track.id && !track.title)) return;
        const tid = track.id ? String(track.id) : '';
        if (window.ProfileManager && typeof window.ProfileManager.blockTrack === 'function') {
            window.ProfileManager.blockTrack(track, { blockArtist });
        }
        if (window.Recommender && typeof window.Recommender.recordFeedback === 'function') {
            window.Recommender.recordFeedback(track, { event: 'skip' });
        }
        if (tid && typeof selectedTrackMap !== 'undefined') {
            selectedTrackMap.delete(tid);
            if (typeof updateBulkPlaylistBar === 'function') updateBulkPlaylistBar();
        }
        // Remove blocked track from upcoming queue entries
        if (window.AudioPlayer && Array.isArray(AudioPlayer.queue)) {
            const normTitle = String(track.title || '').toLowerCase().trim();
            const curIdx = AudioPlayer.currentIndex || 0;
            AudioPlayer.queue = AudioPlayer.queue.filter((qItem, idx) => {
                if (idx <= curIdx) return true;
                if (tid && String(qItem?.id || '') === tid) return false;
                if (normTitle && String(qItem?.title || '').toLowerCase().trim() === normTitle) return false;
                return true;
            });
            if (typeof renderSideQueueContent === 'function') renderSideQueueContent();
        }
        if (tid) {
            document.querySelectorAll(`.track-row[data-track-id="${CSS.escape ? CSS.escape(tid) : tid}"]`).forEach(row => {
                row.classList.add('track-disliked');
                const btn = row.querySelector('[data-action="dislike"]');
                if (btn) btn.classList.add('disliked');
            });
        }
        showToast(`Muted "${track.title || 'track'}" from recommendations`, '👎');
        const cur = AudioPlayer?.getCurrentTrack?.();
        const isCurrent = cur && ((tid && String(cur.id || '') === tid) || (!tid && cur.title === track.title));
        if (isCurrent && AudioPlayer && typeof AudioPlayer.next === 'function') {
            AudioPlayer.next(true);
        }
    }
    window.dislikeTrack = dislikeTrack;
    loadLikedTracks();
    let allLoadedSongs = [];
    const _masterCatalogMap = new Map();
    window.MasterSongCatalog = [];
    window.AllSongPool = allLoadedSongs;

    function registerMasterCatalogTracks(tracks = []) {
        if (!Array.isArray(tracks) || tracks.length === 0) return window.MasterSongCatalog;
        for (const t of tracks) {
            if (!t || (!t.id && !t.title)) continue;
            if (AudioPlayer && typeof AudioPlayer.isPodcastTrack === 'function' && AudioPlayer.isPodcastTrack(t)) continue;
            const key = String(t.id || `${(t.title || '').toLowerCase()}::${(t.artist || '').toLowerCase()}`);
            const prev = _masterCatalogMap.get(key);
            _masterCatalogMap.set(key, prev ? { ...prev, ...t } : t);
        }
        window.MasterSongCatalog = Array.from(_masterCatalogMap.values());
        return window.MasterSongCatalog;
    }

    function setActiveViewSongs(tracks = []) {
        const list = Array.isArray(tracks) ? [...tracks] : [];
        allLoadedSongs = list;
        window.allLoadedSongs = allLoadedSongs;
        registerMasterCatalogTracks(list);
        if (list.length > 0) {
            const seen = new Set(list.map(t => String(t?.id || `${t?.title}::${t?.artist}`)));
            const rest = (window.MasterSongCatalog || []).filter(t => !seen.has(String(t?.id || `${t?.title}::${t?.artist}`)));
            window.AllSongPool = [...list, ...rest];
        } else {
            window.AllSongPool = (window.MasterSongCatalog && window.MasterSongCatalog.length > 0) ? window.MasterSongCatalog : [];
        }
        return allLoadedSongs;
    }

    window.State = {
        get allSongs() {
            return (window.MasterSongCatalog && window.MasterSongCatalog.length > 0)
                ? window.MasterSongCatalog
                : (window.AllSongPool || allLoadedSongs);
        },
        get userQueue() { return AudioPlayer.userQueue || []; },
        get queue() { return AudioPlayer.queue || []; },
        get currentTrack() { return AudioPlayer.getCurrentTrack(); },
        get history_ids() { return (AudioPlayer.history || []).map(t => t.id); },
        get activeLanguage() { return 'all'; },
        get preferredLanguages() { return []; }
    };


    // DOM Elements
    const contentScroll = document.getElementById('contentScroll');

    // ================= THEME TOGGLE (DARK / LIGHT MODE) =================
    const themeToggleBtn = document.getElementById('themeToggleBtn');
    function applyAppTheme(theme) {
        if (theme === 'light') {
            document.body.classList.add('light-theme');
            if (themeToggleBtn) themeToggleBtn.innerHTML = '<span>☀️</span>';
            themeToggleBtn?.setAttribute('title', 'Switch to Dark Mode');
            localStorage.setItem('omonk_theme', 'light');
        } else {
            document.body.classList.remove('light-theme');
            if (themeToggleBtn) themeToggleBtn.innerHTML = '<span>🌙</span>';
            themeToggleBtn?.setAttribute('title', 'Switch to Light Mode');
            localStorage.setItem('omonk_theme', 'dark');
        }
    }

    themeToggleBtn?.addEventListener('click', () => {
        const isCurrentlyLight = document.body.classList.contains('light-theme');
        applyAppTheme(isCurrentlyLight ? 'dark' : 'light');
        showToast(isCurrentlyLight ? 'Dark Mode Active' : 'Light Mode Active', isCurrentlyLight ? '🌙' : '☀️');
    });

    // Restore saved theme on startup
    applyAppTheme(localStorage.getItem('omonk_theme') || 'dark');

    const globalSearchInput = document.getElementById('globalSearchInput');
    const offlineModeToggle = document.getElementById('offlineModeToggle');
    const mobileToolsToggleBtn = document.getElementById('mobileToolsToggleBtn');
    const headerActions = document.getElementById('headerActions');
    mobileToolsToggleBtn?.addEventListener('click', () => {
        const opened = headerActions?.classList.toggle('mobile-tools-open') || false;
        mobileToolsToggleBtn.setAttribute('aria-expanded', String(opened));
        mobileToolsToggleBtn.innerHTML = opened ? '✕ <span>Close</span>' : '☰ <span>Tools</span>';
    });
    headerActions?.addEventListener('click', event => {
        if (!event.target.closest('#mobileToolsToggleBtn') && event.target.closest('button, a')) {
            headerActions.classList.remove('mobile-tools-open');
            mobileToolsToggleBtn?.setAttribute('aria-expanded', 'false');
            if (mobileToolsToggleBtn) mobileToolsToggleBtn.innerHTML = '☰ <span>Tools</span>';
        }
    });
    offlineModeToggle?.addEventListener('change', () => {
        headerActions?.classList.remove('mobile-tools-open');
        mobileToolsToggleBtn?.setAttribute('aria-expanded', 'false');
        if (mobileToolsToggleBtn) mobileToolsToggleBtn.innerHTML = '☰ <span>Tools</span>';
    });
    const openEQBtn = document.getElementById('openEQBtn');
    const eqModal = document.getElementById('eqModal');
    const closeEQModalBtn = document.getElementById('closeEQModalBtn');
    const eqSlidersWrap = document.getElementById('eqSlidersWrap');
    const sidePanel = document.getElementById('sidePanel');
    const sideTabNowPlaying = document.getElementById('sideTabNowPlaying');
    const sideTabQueue = document.getElementById('sideTabQueue');
    const closeSidePanelBtn = document.getElementById('closeSidePanelBtn');
    const sideBodyNowPlaying = document.getElementById('sideBodyNowPlaying');
    const sideBodyQueue = document.getElementById('sideBodyQueue');
    const sideEmptyState = document.getElementById('sideEmptyState');
    const sideNowPlayingContent = document.getElementById('sideNowPlayingContent');
    const openQueueBtn = document.getElementById('openQueueBtn');
    const openLyricsBtn = document.getElementById('openLyricsBtn');
    const lyricsModal = document.getElementById('lyricsModal');
    const closeLyricsModalBtn = document.getElementById('closeLyricsModalBtn');
    const lyricsContainer = document.getElementById('lyricsContainer');
    const lyricsTrackTitle = document.getElementById('lyricsTrackTitle');
    const lyricsTrackArtist = document.getElementById('lyricsTrackArtist');
    const openImportModalBtn = document.getElementById('openImportModalBtn');
    const importModal = document.getElementById('importModal');
    const closeImportModalBtn = document.getElementById('closeImportModalBtn');
    const executeImportBtn = document.getElementById('executeImportBtn');
    const importStatus = document.getElementById('importStatus');

    // Player DOM
    const playerArt = document.getElementById('playerArt');
    const playerTitle = document.getElementById('playerTitle');
    const playerArtist = document.getElementById('playerArtist');
    const playerQualityBadge = document.getElementById('playerQualityBadge');
    const playerLikeBtn = document.getElementById('playerLikeBtn');
    const playerShareBtn = document.getElementById('playerShareBtn');
    const playPauseBtn = document.getElementById('playPauseBtn');
    const prevBtn = document.getElementById('prevBtn');
    const nextBtn = document.getElementById('nextBtn');
    const shuffleBtn = document.getElementById('shuffleBtn');
    const repeatBtn = document.getElementById('repeatBtn');
    const progressTrack = document.getElementById('progressTrack');
    const progressFill = document.getElementById('progressFill');
    const currentTimeEl = document.getElementById('currentTime');
    const totalDurationEl = document.getElementById('totalDuration');
    const volumeSlider = document.getElementById('volumeSlider');
    const muteBtn = document.getElementById('muteBtn');
    const playerDownloadBtn = document.getElementById('playerDownloadBtn');
    const visualizerCanvas = document.getElementById('visualizerCanvas');

    // Initialize Subsystems
    try {
        if (window.OfflineEngine && window.OfflineEngine.init) {
            await window.OfflineEngine.init();
            if (window.OfflineEngine.requestPersistentStorage) {
                await window.OfflineEngine.requestPersistentStorage();
            }
        }
    } catch (e) {
        console.warn('OfflineEngine init failed:', e);
    }
    try {
        if (window.AudioPlayer && visualizerCanvas) window.AudioPlayer.bindVisualizerCanvas(visualizerCanvas);
    } catch(e) {}
    try {
        if (window.Lyrics && lyricsContainer) window.Lyrics.bindContainer(lyricsContainer);
    } catch(e) {}

    // Ensure searchTypeaheadDropdown is mounted directly to document.body
    const typeaheadEl = document.getElementById('searchTypeaheadDropdown');
    if (typeaheadEl && typeaheadEl.parentElement !== document.body) {
        document.body.appendChild(typeaheadEl);
    }

    // Safe URL & HTML Escaping Helpers
    function escapeHtml(str) {
        if (str === null || str === undefined) return '';
        return String(str).replace(/[&<>'"]/g, function(m) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[m];
        });
    }

    function sanitizeUrl(url, fallback = 'icon-512.png') {
        if (!url || typeof url !== 'string') return fallback;
        const clean = url.trim();
        if (!clean || clean === 'undefined' || clean === 'null') return fallback;
        if (/^(?:javascript|vbscript):/i.test(clean)) return fallback;
        if (/^data:/i.test(clean)) {
            return /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml)[;,]/i.test(clean) ? clean : fallback;
        }
        if (/^https?:\/\//i.test(clean) || /^blob:/i.test(clean) || clean.startsWith('/') || clean.startsWith('./') || clean.startsWith('assets/') || /^[a-z0-9_.-]+\.(?:png|jpg|jpeg|webp|svg|ico)$/i.test(clean)) {
            return clean;
        }
        return fallback;
    }

    function sanitizeCssUrl(url, fallback = 'assets/omonk_logo.jpg') {
        const safe = sanitizeUrl(url, fallback);
        return safe.replace(/['"()\\<>]/g, '');
    }

    // Multi-Select Track State & Floating Playlist Builder Bar
    const selectedTrackMap = new Map();
    let currentViewRenderedTracks = [];

    function clearTrackSelection() {
        selectedTrackMap.clear();
        document.querySelectorAll('.track-select-checkbox').forEach(cb => { cb.checked = false; });
        document.querySelectorAll('.track-row.selected-track').forEach(row => row.classList.remove('selected-track'));
        updateBulkPlaylistBar();
    }

    function selectAllVisibleTracks(tracksList = currentViewRenderedTracks) {
        const list = Array.isArray(tracksList) ? tracksList : [];
        list.forEach(t => {
            if (t && t.id) selectedTrackMap.set(String(t.id), t);
        });
        document.querySelectorAll('.track-row[data-track-id]').forEach(row => {
            const tid = row.getAttribute('data-track-id');
            if (tid && selectedTrackMap.has(tid)) {
                row.classList.add('selected-track');
                const cb = row.querySelector('.track-select-checkbox');
                if (cb) cb.checked = true;
            }
        });
        updateBulkPlaylistBar();
    }

    function ensureBulkPlaylistBar() {
        let bar = document.getElementById('bulkPlaylistBar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'bulkPlaylistBar';
            bar.className = 'bulk-playlist-bar';
            bar.setAttribute('aria-live', 'polite');
            bar.innerHTML = `
                <div class="bulk-playlist-info">
                    <span class="bulk-count-pill" id="bulkSelectedCount">0 selected</span>
                    <button type="button" class="btn-chip bulk-chip" id="bulkSelectAllBtn">Select All</button>
                    <button type="button" class="btn-chip bulk-chip" id="bulkClearSelectionBtn">Clear</button>
                </div>
                <div class="bulk-playlist-actions">
                    <button type="button" class="btn-chip bulk-chip" id="bulkAddToExistingBtn">➕ Add to Playlist</button>
                    <button type="button" class="btn-chip primary neon-import-btn bulk-chip" id="bulkCreatePlaylistBtn">✨ Create Playlist</button>
                </div>
            `;
            document.body.appendChild(bar);

            bar.querySelector('#bulkSelectAllBtn')?.addEventListener('click', () => {
                const allVisibleSelected = currentViewRenderedTracks.length > 0 && currentViewRenderedTracks.every(t => t?.id && selectedTrackMap.has(String(t.id)));
                if (allVisibleSelected) {
                    clearTrackSelection();
                } else {
                    selectAllVisibleTracks(currentViewRenderedTracks);
                }
            });
            bar.querySelector('#bulkClearSelectionBtn')?.addEventListener('click', () => clearTrackSelection());
            bar.querySelector('#bulkAddToExistingBtn')?.addEventListener('click', () => {
                const items = Array.from(selectedTrackMap.values());
                if (items.length === 0) return;
                openAddToPlaylistModal(items);
            });
            bar.querySelector('#bulkCreatePlaylistBtn')?.addEventListener('click', () => {
                const items = Array.from(selectedTrackMap.values());
                if (items.length === 0) return;
                openCreatePlaylistModal(items);
            });
        }
        return bar;
    }

    function updateBulkPlaylistBar() {
        const bar = ensureBulkPlaylistBar();
        const count = selectedTrackMap.size;
        bar.classList.toggle('active', count > 0);
        const countEl = bar.querySelector('#bulkSelectedCount');
        if (countEl) countEl.textContent = `${count} song${count === 1 ? '' : 's'} selected`;
        const selAllBtn = bar.querySelector('#bulkSelectAllBtn');
        if (selAllBtn) {
            const allSelected = currentViewRenderedTracks.length > 0 && currentViewRenderedTracks.every(t => t?.id && selectedTrackMap.has(String(t.id)));
            selAllBtn.textContent = allSelected ? 'Deselect View' : `Select All (${currentViewRenderedTracks.length})`;
            selAllBtn.style.display = currentViewRenderedTracks.length > 0 ? 'inline-flex' : 'none';
        }
    }

    // Setup Toast Utility (XSS-safe DOM creation)
    window.showToast = (msg, icon = '🎵') => {
        const container = document.getElementById('toastContainer');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = 'toast';
        const iconSpan = document.createElement('span');
        iconSpan.textContent = String(icon ?? '🎵');
        const msgSpan = document.createElement('span');
        msgSpan.textContent = String(msg ?? '');
        toast.appendChild(iconSpan);
        toast.appendChild(msgSpan);
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(10px)';
            toast.style.transition = 'all 0.3s';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    };

    // ==========================================================================
    // PLAYLIST MODALS ENGINE (Create Playlist & Add to Playlist)
    // ==========================================================================
    const addToPlaylistModal = document.getElementById('addToPlaylistModal');
    const closeAddToPlaylistModalBtn = document.getElementById('closeAddToPlaylistModalBtn');
    const targetTrackArt = document.getElementById('targetTrackArt');
    const targetTrackTitle = document.getElementById('targetTrackTitle');
    const targetTrackArtist = document.getElementById('targetTrackArtist');
    const quickNewPlaylistInput = document.getElementById('quickNewPlaylistInput');
    const quickCreatePlaylistBtn = document.getElementById('quickCreatePlaylistBtn');
    const addToPlaylistList = document.getElementById('addToPlaylistList');

    const createPlaylistModal = document.getElementById('createPlaylistModal');
    const closeCreatePlaylistModalBtn = document.getElementById('closeCreatePlaylistModalBtn');
    const newPlaylistModalNameInput = document.getElementById('newPlaylistModalNameInput');
    const newPlaylistModalDescInput = document.getElementById('newPlaylistModalDescInput');
    const submitCreatePlaylistBtn = document.getElementById('submitCreatePlaylistBtn');
    const playerAddToPlaylistBtn = document.getElementById('playerAddToPlaylistBtn');
    const _playerArtEl = document.getElementById('playerArt');
    if (_playerArtEl) {
        _playerArtEl.addEventListener('error', function onPlayerArtError() {
            const fb = _playerArtEl.getAttribute('data-fallback-src') || 'icon-512.png';
            if (_playerArtEl.getAttribute('src') !== fb) _playerArtEl.setAttribute('src', fb);
        }, { once: false });
    }

    let currentTargetTracksForPlaylist = [];
    let pendingTracksForNewPlaylist = [];

    function renderAddToPlaylistModalList(tracksInput) {
        if (!addToPlaylistList) return;
        const tracks = Array.isArray(tracksInput) ? tracksInput.filter(Boolean) : (tracksInput ? [tracksInput] : []);
        const playlists = Importer.getPlaylists() || [];
        if (playlists.length === 0) {
            addToPlaylistList.innerHTML = `<div style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 20px;">No playlists yet. Type a name above to create your first!</div>`;
            return;
        }

        const isTrackInPl = (pl, trk) => (pl.tracks || []).some(t =>
            t.id === trk.id ||
            (t.title && trk.title && t.title.toLowerCase().trim() === trk.title.toLowerCase().trim() &&
             t.artist && trk.artist && t.artist.toLowerCase().trim() === trk.artist.toLowerCase().trim())
        );

        addToPlaylistList.innerHTML = playlists.map(pl => {
            const safePlId = escapeHtml(String(pl.id || ''));
            const safePlName = escapeHtml(decodeHtmlEntities(pl.name || 'Playlist'));
            const safePlSource = escapeHtml(decodeHtmlEntities(pl.source || 'Custom'));
            const safeArt = escapeHtml(sanitizeUrl(pl.artwork, 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=100'));
            const inPlaylist = tracks.length > 0 && tracks.every(trk => isTrackInPl(pl, trk));
            return `
                <div class="playlist-modal-item ${inPlaylist ? 'in-playlist' : ''}" data-pl-id="${safePlId}">
                    <div class="playlist-modal-item-info">
                        <img class="playlist-modal-item-art" src="${safeArt}" alt="${safePlName}" data-fallback-src="https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=100">
                        <div class="playlist-modal-item-text">
                            <div class="playlist-modal-item-name">${safePlName}</div>
                            <div class="playlist-modal-item-count">${(pl.tracks || []).length} songs • ${safePlSource}</div>
                        </div>
                    </div>
                    <button class="playlist-modal-add-btn ${inPlaylist ? 'added' : ''}" data-pl-action-id="${safePlId}">
                        ${inPlaylist ? 'In Playlist ✓' : (tracks.length > 1 ? `Add ${tracks.length} +` : 'Add +')}
                    </button>
                </div>
            `;
        }).join('');

        addToPlaylistList.querySelectorAll('[data-pl-action-id]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const plId = btn.getAttribute('data-pl-action-id');
                const pl = Importer.getPlaylistById(plId);
                if (!pl || tracks.length === 0) return;
                const res = typeof Importer.addTracksToPlaylist === 'function'
                    ? Importer.addTracksToPlaylist(plId, tracks)
                    : (() => {
                        let addedCount = 0;
                        let skippedCount = 0;
                        for (const trk of tracks) {
                            const r = Importer.addTrackToPlaylist(plId, trk);
                            if (r.success) addedCount++;
                            else skippedCount++;
                        }
                        return { success: addedCount > 0, addedCount, skippedCount };
                    })();

                if (res.addedCount > 0) {
                    const label = tracks.length === 1
                        ? `Added "${tracks[0].title}" to ${pl.name}!`
                        : `Added ${res.addedCount} song${res.addedCount === 1 ? '' : 's'} to ${pl.name}!`;
                    showToast(label, '🎵');
                    btn.classList.add('added');
                    btn.textContent = 'In Playlist ✓';
                    btn.closest('.playlist-modal-item')?.classList.add('in-playlist');
                    if (tracks.length > 1) {
                        clearTrackSelection();
                        addToPlaylistModal?.classList.remove('active');
                    }
                    if (currentView === 'library' || currentView === 'playlist-detail') {
                        renderView(currentView, currentView === 'playlist-detail' ? plId : null);
                    }
                } else {
                    showToast(`Selected track${tracks.length > 1 ? 's are' : ' is'} already in ${pl.name}`, 'ℹ️');
                }
            });
        });
    }

    function openAddToPlaylistModal(trackOrTracks) {
        const tracks = Array.isArray(trackOrTracks) ? trackOrTracks.filter(Boolean) : (trackOrTracks ? [trackOrTracks] : []);
        if (tracks.length === 0) {
            showToast('No track selected', '⚠️');
            return;
        }
        currentTargetTracksForPlaylist = tracks;
        const first = tracks[0];
        if (targetTrackTitle) {
            targetTrackTitle.textContent = tracks.length > 1
                ? `${tracks.length} Selected Songs`
                : (first.title || 'Untitled Track');
        }
        if (targetTrackArtist) {
            targetTrackArtist.textContent = tracks.length > 1
                ? `${first.title || 'Track'} and ${tracks.length - 1} more`
                : (first.artist || 'Unknown Artist');
        }
        if (targetTrackArt) {
            targetTrackArt.src = sanitizeUrl(first.artwork || first.image, 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=100');
        }
        if (quickNewPlaylistInput) quickNewPlaylistInput.value = '';
        renderAddToPlaylistModalList(tracks);
        addToPlaylistModal?.classList.add('active');
    }
    window.openAddToPlaylistModal = openAddToPlaylistModal;

    closeAddToPlaylistModalBtn?.addEventListener('click', () => {
        addToPlaylistModal?.classList.remove('active');
        currentTargetTracksForPlaylist = [];
    });

    quickCreatePlaylistBtn?.addEventListener('click', () => {
        const name = (quickNewPlaylistInput?.value || '').trim();
        if (!name) {
            showToast('Enter a playlist name', '⚠️');
            return;
        }
        if (!currentTargetTracksForPlaylist || currentTargetTracksForPlaylist.length === 0) return;
        const newPl = Importer.createPlaylist(name);
        let addedCount = 0;
        if (typeof Importer.addTracksToPlaylist === 'function') {
            const res = Importer.addTracksToPlaylist(newPl.id, currentTargetTracksForPlaylist);
            addedCount = Number(res?.addedCount || 0);
        } else {
            currentTargetTracksForPlaylist.forEach(trk => {
                const r = Importer.addTrackToPlaylist(newPl.id, trk);
                if (r?.success) addedCount++;
            });
        }
        showToast(`Created "${newPl.name}" with ${addedCount} song${addedCount === 1 ? '' : 's'}!`, '✨');
        quickNewPlaylistInput.value = '';
        if (n > 1) clearTrackSelection();
        currentTargetTracksForPlaylist = [];
        addToPlaylistModal?.classList.remove('active');
        if (currentView === 'library') {
            renderLibraryView();
        }
    });

    quickNewPlaylistInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') quickCreatePlaylistBtn?.click();
    });

    // Create New Playlist Modal
    function openCreatePlaylistModal(initialTracks = []) {
        pendingTracksForNewPlaylist = Array.isArray(initialTracks) ? initialTracks.filter(Boolean) : [];
        if (newPlaylistModalNameInput) newPlaylistModalNameInput.value = '';
        if (newPlaylistModalDescInput) {
            newPlaylistModalDescInput.value = pendingTracksForNewPlaylist.length > 0
                ? `${pendingTracksForNewPlaylist.length} curated tracks`
                : '';
        }
        createPlaylistModal?.classList.add('active');
        setTimeout(() => newPlaylistModalNameInput?.focus(), 100);
    }
    window.openCreatePlaylistModal = openCreatePlaylistModal;

    closeCreatePlaylistModalBtn?.addEventListener('click', () => {
        createPlaylistModal?.classList.remove('active');
        pendingTracksForNewPlaylist = [];
    });

    submitCreatePlaylistBtn?.addEventListener('click', () => {
        const name = (newPlaylistModalNameInput?.value || '').trim();
        const desc = (newPlaylistModalDescInput?.value || '').trim();
        if (!name) {
            showToast('Please enter a playlist name', '⚠️');
            return;
        }
        const newPl = Importer.createPlaylist(name, desc);
        if (pendingTracksForNewPlaylist.length > 0) {
            let addedCount = 0;
            if (typeof Importer.addTracksToPlaylist === 'function') {
                const res = Importer.addTracksToPlaylist(newPl.id, pendingTracksForNewPlaylist);
                addedCount = Number(res?.addedCount || 0);
            } else {
                pendingTracksForNewPlaylist.forEach(trk => {
                    const r = Importer.addTrackToPlaylist(newPl.id, trk);
                    if (r?.success) addedCount++;
                });
            }
            showToast(`Created "${newPl.name}" with ${addedCount} song${addedCount === 1 ? '' : 's'}!`, '📚');
            clearTrackSelection();
            pendingTracksForNewPlaylist = [];
        } else {
            showToast(`Created playlist "${newPl.name}"!`, '📚');
        }
        createPlaylistModal?.classList.remove('active');
        if (currentView === 'library') {
            renderLibraryView();
        } else {
            renderView('playlist-detail', newPl.id);
        }
    });

    newPlaylistModalNameInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitCreatePlaylistBtn?.click();
    });

    // Player bar Add to Playlist button
    playerAddToPlaylistBtn?.addEventListener('click', () => {
        const cur = AudioPlayer.getCurrentTrack();
        if (cur) {
            openAddToPlaylistModal(cur);
        } else {
            showToast('No song currently playing', '⚠️');
        }
    });



    // Robust Duration Normalizer: converts seconds, strings ("3:45"), ms to integer seconds
    function parseDurationToSeconds(dur) {
        if (!dur && dur !== 0) return 210;
        if (typeof dur === 'number' && !isNaN(dur) && dur > 0) {
            return dur > 10000 ? Math.round(dur / 1000) : Math.round(dur);
        }
        if (typeof dur === 'string') {
            const clean = dur.trim();
            if (clean.includes(':')) {
                const parts = clean.split(':').map(p => parseInt(p, 10) || 0);
                if (parts.length === 2) return parts[0] * 60 + parts[1];
                if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
            }
            const n = parseInt(clean, 10);
            if (!isNaN(n) && n > 0) {
                return n > 10000 ? Math.round(n / 1000) : n;
            }
        }
        return 210;
    }

    // Format Seconds / Strings to clean MM:SS
    function formatTime(sec) {
        if (!sec && sec !== 0) return '0:00';
        if (typeof sec === 'string') {
            const clean = sec.trim();
            if (clean.includes(':')) {
                // If it looks like "3:45", validate and ensure valid format
                const parts = clean.split(':');
                if (parts.length === 2 && !isNaN(parseInt(parts[0], 10)) && !isNaN(parseInt(parts[1], 10))) {
                    const m = parseInt(parts[0], 10);
                    const s = parseInt(parts[1], 10);
                    return `${m}:${s < 10 ? '0' : ''}${s}`;
                }
            }
            sec = parseFloat(clean);
        }
        if (isNaN(sec) || sec <= 0) return '0:00';
        if (sec > 10000) sec = Math.round(sec / 1000);
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${s < 10 ? '0' : ''}${s}`;
    }

    // 1. Universal Catalog Mode (No language selection lock or startup modal)
    SpotifyEngine.setPreferredLanguages([]);

    // 2. Navigation Handling
    function updateSidebarActiveState(viewName) {
        document.querySelectorAll('.sidebar .nav-item').forEach(n => n.classList.remove('active'));
        document.querySelectorAll('.mobile-bottom-nav .mobile-nav-item').forEach(n => n.classList.remove('active'));

        let targetKey = viewName;
        if (viewName === 'podcast-detail') targetKey = 'podcasts';
        else if (viewName === 'artist-detail') targetKey = 'artists';
        else if (viewName === 'playlist-detail') targetKey = 'library';
        else if (viewName === 'album-detail') targetKey = 'home';

        const sidebarMatch = document.querySelector(`.sidebar .nav-item[data-view="${targetKey}"]`);
        if (sidebarMatch) sidebarMatch.classList.add('active');

        const mobileMatch = document.querySelector(`.mobile-bottom-nav .mobile-nav-item[data-view="${targetKey}"]`);
        if (mobileMatch) mobileMatch.classList.add('active');
    }

    let _deepLinkRequestToken = 0;
    let _skipNextDynamicUrlSync = false;
    let _canonicalHomePinned = false;

    function getCanonicalBaseUrl() {
        return window.location.origin + '/';
    }

    async function navigateToCanonicalHome({ pushHistory = true, render = true } = {}) {
        _deepLinkRequestToken++;
        _canonicalHomePinned = true;
        const canonicalUrl = getCanonicalBaseUrl();
        try {
            if (window.location.href !== canonicalUrl) {
                const stateObj = { view: 'home', isCanonicalHome: true };
                if (pushHistory) {
                    window.history.pushState(stateObj, 'Omonk • Music Player', canonicalUrl);
                } else {
                    window.history.replaceState(stateObj, 'Omonk • Music Player', canonicalUrl);
                }
            }
        } catch (e) {
            console.warn('[CanonicalHome] History update warning:', e);
        }
        const curTrack = (typeof AudioPlayer !== 'undefined' && AudioPlayer.getCurrentTrack) ? AudioPlayer.getCurrentTrack() : null;
        if (!curTrack || !(AudioPlayer.isPlaying || !AudioPlayer.audio?.paused)) {
            document.title = 'Omonk • Music Player';
        }
        if (render) {
            await renderView('home');
        }
    }
    window.navigateToCanonicalHome = navigateToCanonicalHome;

    document.querySelectorAll('.sidebar .nav-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const view = item.getAttribute('data-view');
            if (view === 'home') {
                navigateToCanonicalHome({ pushHistory: true, render: true });
            } else {
                renderView(view);
            }
        });
    });

    document.getElementById('brandLogo')?.addEventListener('click', (e) => {
        e.preventDefault();
        navigateToCanonicalHome({ pushHistory: true, render: true });
    });

    document.querySelectorAll('.mobile-brand-logo-wrap').forEach(logoEl => {
        logoEl.addEventListener('click', (e) => {
            e.preventDefault();
            navigateToCanonicalHome({ pushHistory: true, render: true });
        });
    });

    // PWA Install Prompt
    let deferredPrompt = null;
    const installAppBtn = document.getElementById('installAppBtn');
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        if (installAppBtn) installAppBtn.style.display = 'inline-flex';
    });

    installAppBtn?.addEventListener('click', async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            if (outcome === 'accepted') {
                showToast('App installed to your device!', '📱');
            }
            deferredPrompt = null;
        } else {
            const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
            if (isIOS) {
                showToast('To install: Tap Share ⎋ -> Add to Home Screen ⊞', '📱');
            } else {
                showToast('Installed / PWA standalone mode active', '📱');
            }
        }
    });

    // Non-blocking Manual Chart Sync (Single-flight across all sync triggers; never interrupts playback or reloads PWA)
    let _activeManualChartSyncPromise = null;
    async function performManualChartSync({
        timeframe = 'all',
        lang = null,
        buttonEl = null,
        loadingHtml = '<span>⏳ Syncing...</span>',
        restoreHtml = null,
        startToast = null
    } = {}) {
        if (_activeManualChartSyncPromise) {
            showToast('Chart synchronization already in progress...', '⏳');
            return _activeManualChartSyncPromise;
        }
        const targetLang = (lang || 'all').toLowerCase();
        const prevHtml = buttonEl ? (restoreHtml || buttonEl.innerHTML) : '';
        if (buttonEl) {
            buttonEl.disabled = true;
            buttonEl.innerHTML = loadingHtml;
        }
        if (startToast) showToast(startToast, '⚡');

        _activeManualChartSyncPromise = (async () => {
            try {
                const res = await fetch(`${API_PREFIX}/api/sync-charts?timeframe=${encodeURIComponent(timeframe)}&lang=${encodeURIComponent(targetLang)}&_t=${Date.now()}`);
                if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }
                const data = await res.json();
                if (data && data.fallbackUsed) {
                    showToast('Upstream charts temporarily unavailable — kept cached charts', '⚠️');
                } else if (data && data.success) {
                    showToast(
                        timeframe === 'all'
                            ? 'Charts synchronized live without interrupting playback!'
                            : `${targetLang === 'all' ? 'All' : targetLang.toUpperCase()} ${timeframe} charts synced live!`,
                        '✨'
                    );
                } else if (data && data.error) {
                    showToast(`Sync issue: ${data.error}`, '⚠️');
                } else {
                    showToast('Chart sync completed using active cache', '⚡');
                }
                return data;
            } catch (err) {
                console.warn('[ManualSync] Error:', err);
                showToast('Chart sync failed — kept existing chart data', '⚠️');
                return { success: false, error: err?.message || 'Sync failed' };
            }
        })();

        try {
            return await _activeManualChartSyncPromise;
        } finally {
            _activeManualChartSyncPromise = null;
            if (buttonEl) {
                buttonEl.disabled = false;
                if (buttonEl.id === 'syncRefreshBtn' || buttonEl.id === 'mobileSyncBtn') {
                    const hasUpdate = buttonEl.classList.contains('has-update');
                    const iconId = buttonEl.id === 'mobileSyncBtn' ? 'mobileSyncIcon' : 'syncRefreshIcon';
                    const textId = buttonEl.id === 'mobileSyncBtn' ? 'mobileSyncText' : 'syncRefreshText';
                    buttonEl.innerHTML = `<span id="${iconId}">🔄</span><span id="${textId}">${hasUpdate ? 'Update' : 'Sync'}</span>`;
                } else {
                    buttonEl.innerHTML = prevHtml;
                }
            }
            if (currentView === 'weekly-hits' || currentView === 'daily-hits' || currentView === 'monthly-hits' || currentView === 'hits' || currentView === 'home' || currentView === 'discover') {
                renderView(currentView);
            }
        }
    }

    function shuffleArray(items) {
        const copy = Array.isArray(items) ? [...items] : [];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    // Live Weekly Sync Handler (Foolproof with guaranteed button state reset & concurrency lock)
    const syncWeeklyBtn = document.getElementById('syncWeeklyBtn');
    if (syncWeeklyBtn) {
        syncWeeklyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            performManualChartSync({
                timeframe: 'all',
                lang: (currentView === 'hits' || currentView === 'daily-hits' || currentView === 'weekly-hits' || currentView === 'monthly-hits' || currentView === 'home') ? (currentChartLang || 'all') : getActiveLanguage(),
                buttonEl: syncWeeklyBtn,
                loadingHtml: '<span>⏳ Syncing...</span>',
                restoreHtml: '<span>⚡ Live Weekly Sync</span>'
            });
        });
    }

    // Mobile Bottom Nav Bindings
    document.querySelectorAll('.mobile-bottom-nav .mobile-nav-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const view = item.getAttribute('data-view');
            document.querySelectorAll('.mobile-bottom-nav .mobile-nav-item').forEach(n => n.classList.remove('active'));
            item.classList.add('active');
            if (view === 'home') {
                navigateToCanonicalHome({ pushHistory: true, render: true });
            } else {
                renderView(view);
            }
        });
    });

    // 3. Render Views
    let activeRenderId = 0;
    async function renderView(viewName, param = null) {
        const renderId = ++activeRenderId;
        currentView = viewName;
        updateSidebarActiveState(viewName);
        if (contentScroll) {
            contentScroll.scrollTop = 0;
            contentScroll.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        }
        contentScroll.innerHTML = '<div style="text-align: center; padding: 40px;"><div class="pulse-loader"></div><p style="color: var(--text-muted); margin-top: 10px;">Loading lossless content...</p></div>';

        const renderPage = async () => {
            if (viewName === 'browse') {
                await renderBrowseView();
            } else if (viewName === 'home') {
                await renderHomeView();
            } else if (viewName === 'artists') {
                await renderArtistsView();
            } else if (viewName === 'artist-detail') {
                await renderArtistDetailView(param);
            } else if (viewName === 'hits' || viewName === 'daily-hits' || viewName === 'weekly-hits' || viewName === 'monthly-hits') {
                if (viewName === 'daily-hits') currentChartType = 'daily';
                else if (viewName === 'weekly-hits') currentChartType = 'weekly';
                else if (viewName === 'monthly-hits') currentChartType = 'monthly';
                await renderHitsView();
            } else if (viewName === 'discover') {
                await renderDiscoverView();
            } else if (viewName === 'offline') {
                await renderOfflineView();
            } else if (viewName === 'library') {
                await renderLibraryView();
            } else if (viewName === 'playlist-detail') {
                await renderPlaylistDetailView(param);
            } else if (viewName === 'podcasts') {
                await renderPodcastsView();
            } else if (viewName === 'podcast-detail') {
                await renderPodcastDetailView(param);
            } else if (viewName === 'liked') {
                await renderLikedView();
            } else if (viewName === 'recent') {
                await renderRecentView();
            } else {
                await renderHomeView();
            }
        };

        let timeoutId;
        try {
            await Promise.race([
                renderPage(),
                new Promise((_, reject) => {
                    timeoutId = setTimeout(() => reject(new Error('Page load timed out. Check your connection and try again.')), 20000);
                })
            ]);
        } catch (error) {
            console.error('[Navigation] Failed to load ' + viewName + ':', error);
            if (renderId === activeRenderId) {
                contentScroll.innerHTML = '<div style="text-align:center; padding:48px 24px;"><p style="color:var(--text-muted); margin-bottom:16px;">Unable to load this page. Please try again.</p><button type="button" class="btn-primary" data-retry-view>Try again</button></div>';
                contentScroll.querySelector('[data-retry-view]')?.addEventListener('click', () => renderView(viewName, param), { once: true });
            }
        } finally {
            clearTimeout(timeoutId);
        }
    }

    const CHART_MARKET_CONFIG = {
        all: { code: 'all', label: 'All Charts', badge: 'MULTI-MARKET TOP 50', subtitle: 'Cross-regional lossless Top 50 combining Tamil, English, Telugu, Hindi & Global hits', gradient: 'linear-gradient(135deg, rgba(29, 185, 84, 0.35), rgba(0, 210, 255, 0.25) 60%, rgba(15, 23, 42, 0.92))', emoji: '🔥', spotifyName: 'Top Charts All Markets' },
        tamil: { code: 'tamil', label: 'Tamil', badge: 'HOT HITS TAMIL', subtitle: 'Spotify Hot Hits Tamil • Kollywood viral & lossless chartbusters', gradient: 'linear-gradient(135deg, rgba(245, 158, 11, 0.42), rgba(225, 29, 72, 0.32) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇮🇳', spotifyName: 'Hot Hits Tamil' },
        english: { code: 'english', label: 'English', badge: "TODAY'S TOP HITS", subtitle: 'Spotify Top Hits English • Billboard & UK chart-toppers', gradient: 'linear-gradient(135deg, rgba(139, 92, 246, 0.42), rgba(59, 130, 246, 0.32) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇬🇧', spotifyName: "Today's Top Hits" },
        telugu: { code: 'telugu', label: 'Telugu', badge: 'HOT HITS TELUGU', subtitle: 'Spotify Hot Hits Telugu • Tollywood blockbusters & viral hits', gradient: 'linear-gradient(135deg, rgba(239, 68, 68, 0.42), rgba(249, 115, 22, 0.32) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇮🇳', spotifyName: 'Hot Hits Telugu' },
        hindi: { code: 'hindi', label: 'Hindi', badge: 'TOP 50 INDIA', subtitle: 'Spotify Top 50 India & Hot Hits Hindi • Bollywood anthems', gradient: 'linear-gradient(135deg, rgba(16, 185, 129, 0.42), rgba(13, 148, 136, 0.32) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇮🇳', spotifyName: 'Top 50 - India' },
        global: { code: 'global', label: 'Global', badge: 'TOP 50 GLOBAL', subtitle: 'Spotify Top 50 Global • Worldwide viral & most-streamed hits', gradient: 'linear-gradient(135deg, rgba(6, 182, 212, 0.42), rgba(37, 99, 235, 0.32) 60%, rgba(15, 23, 42, 0.92))', emoji: '🌐', spotifyName: 'Top 50 - Global' },
        malayalam: { code: 'malayalam', label: 'Malayalam', badge: 'HOT HITS MALAYALAM', subtitle: 'Spotify Hot Hits Malayalam • Mollywood trending tracks', gradient: 'linear-gradient(135deg, rgba(6, 182, 212, 0.38), rgba(16, 185, 129, 0.3) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇮🇳', spotifyName: 'Hot Hits Malayalam' },
        kannada: { code: 'kannada', label: 'Kannada', badge: 'HOT HITS KANNADA', subtitle: 'Spotify Hot Hits Kannada • Sandalwood top hits', gradient: 'linear-gradient(135deg, rgba(234, 179, 8, 0.38), rgba(217, 119, 6, 0.3) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇮🇳', spotifyName: 'Hot Hits Kannada' },
        punjabi: { code: 'punjabi', label: 'Punjabi', badge: 'HOT HITS PUNJABI', subtitle: 'Spotify Hot Hits Punjabi • Urban Desi & Bhangra bangers', gradient: 'linear-gradient(135deg, rgba(236, 72, 153, 0.38), rgba(225, 29, 72, 0.3) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇮🇳', spotifyName: 'Hot Hits Punjabi' },
        spanish: { code: 'spanish', label: 'Spanish', badge: 'VIVA LATINO', subtitle: 'Spotify Viva Latino & Éxitos España • Global Latin hits', gradient: 'linear-gradient(135deg, rgba(249, 115, 22, 0.38), rgba(220, 38, 38, 0.3) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇪🇸', spotifyName: 'Viva Latino' },
        kpop: { code: 'kpop', label: 'K-Pop', badge: 'K-POP ON!', subtitle: 'Spotify K-Pop ON! • Seoul chart-toppers & idol hits', gradient: 'linear-gradient(135deg, rgba(217, 70, 239, 0.38), rgba(147, 51, 234, 0.3) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇰🇷', spotifyName: 'K-Pop ON!' },
        japanese: { code: 'japanese', label: 'Japanese', badge: 'TOP 50 JAPAN', subtitle: 'Spotify Top 50 Japan • J-Pop & Anime anthems', gradient: 'linear-gradient(135deg, rgba(99, 102, 241, 0.38), rgba(14, 165, 233, 0.3) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇯🇵', spotifyName: 'Top 50 - Japan' },
        french: { code: 'french', label: 'French', badge: 'TOP 50 FRANCE', subtitle: 'Spotify Top 50 France • French Pop & Urban hits', gradient: 'linear-gradient(135deg, rgba(59, 130, 246, 0.38), rgba(124, 58, 237, 0.3) 60%, rgba(15, 23, 42, 0.92))', emoji: '🇫🇷', spotifyName: 'Top 50 - France' }
    };
    const PRIMARY_CHART_MARKETS = ['all', 'tamil', 'english', 'telugu', 'hindi', 'global'];
    const ALL_CHART_MARKETS = ['all', 'tamil', 'english', 'telugu', 'hindi', 'global', 'malayalam', 'kannada', 'punjabi', 'spanish', 'kpop', 'japanese', 'french'];

    // 3A. Home View (High-Fidelity Omonk Implementation)
    async function renderHomeView() {
        const lang = currentChartLang || 'all';
        let activeHomeTf = 'daily';
        let dailyTracks = [];
        let artists = [];

        try {
            const fetchHomeData = async url => {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 8000);
                try {
                    return await fetch(url, { signal: controller.signal });
                } finally {
                    clearTimeout(timeout);
                }
            };
            const [hitsRes, artistsRes] = await Promise.all([
                fetchHomeData(`${API_PREFIX}/api/charts?type=daily&lang=${encodeURIComponent(lang)}&resolve=false&_t=${Date.now()}`),
                fetchHomeData(`${API_PREFIX}/api/artists?lang=all`)
            ]);
            const hitsData = await hitsRes.json();
            dailyTracks = hitsData.tracks || [];
            if (!dailyTracks || dailyTracks.length === 0) {
                dailyTracks = await getEmbeddedChartTracks('daily', lang);
            }
            if (!dailyTracks || dailyTracks.length === 0) {
                dailyTracks = [
                    { id: 'seed_h1', title: "Party Dance Theme", artist: "Arrol Corelli", album: "Party Dance", language: "tamil", artwork: "assets/foryou_radar.jpg", image: "assets/foryou_radar.jpg", duration: 180 },
                    { id: 'seed_h2', title: "Hukum - Thalaivar Alappara", artist: "Anirudh Ravichander", album: "Jailer", language: "tamil", artwork: "assets/artists/anirudh.jpg", image: "assets/artists/anirudh.jpg", duration: 207 },
                    { id: 'seed_h3', title: "Naa Ready", artist: "Thalapathy Vijay, Anirudh Ravichander", album: "Leo", language: "tamil", artwork: "assets/foryou_chill.jpg", image: "assets/foryou_chill.jpg", duration: 248 },
                    { id: 'seed_h4', title: "Arabic Kuthu", artist: "Anirudh Ravichander, Jonita Gandhi", album: "Beast", language: "tamil", artwork: "assets/foryou_tamil50.jpg", image: "assets/foryou_tamil50.jpg", duration: 280 },
                    { id: 'seed_h5', title: "Vathi Coming", artist: "Anirudh Ravichander, Gana Balachandar", album: "Master", language: "tamil", artwork: "assets/foryou_radar.jpg", image: "assets/foryou_radar.jpg", duration: 230 },
                    { id: 'seed_h6', title: "Kaavaalaa", artist: "Anirudh Ravichander, Shilpa Rao", album: "Jailer", language: "tamil", artwork: "assets/foryou_mood.jpg", image: "assets/foryou_mood.jpg", duration: 191 }
                ];
            }
            setActiveViewSongs(dailyTracks);

            const artData = await artistsRes.json();
            artists = artData.artists || [];
        } catch (e) {
            console.error('Home load error; rendering bundled fallback:', e);
            // The bundled chart lookup can be network backed too. Render local
            // fallback cards immediately when either optional API has failed.
            dailyTracks = [];
            if (!dailyTracks || dailyTracks.length === 0) {
                dailyTracks = [
                    { id: 'seed_h1', title: "Party Dance Theme", artist: "Arrol Corelli", album: "Party Dance", language: "tamil", artwork: "assets/foryou_radar.jpg", image: "assets/foryou_radar.jpg", duration: 180 },
                    { id: 'seed_h2', title: "Hukum - Thalaivar Alappara", artist: "Anirudh Ravichander", album: "Jailer", language: "tamil", artwork: "assets/artists/anirudh.jpg", image: "assets/artists/anirudh.jpg", duration: 207 },
                    { id: 'seed_h3', title: "Naa Ready", artist: "Thalapathy Vijay, Anirudh Ravichander", album: "Leo", language: "tamil", artwork: "assets/foryou_chill.jpg", image: "assets/foryou_chill.jpg", duration: 248 },
                    { id: 'seed_h4', title: "Arabic Kuthu", artist: "Anirudh Ravichander, Jonita Gandhi", album: "Beast", language: "tamil", artwork: "assets/foryou_tamil50.jpg", image: "assets/foryou_tamil50.jpg", duration: 280 }
                ];
            }
            setActiveViewSongs(dailyTracks);
        }

        const heroTrack = dailyTracks[0] || {
            title: "Party Dance Theme",
            artist: "Arrol Corelli",
            album: "Party Dance",
            quality: "320 kbps AAC",
            artwork: "assets/foryou_radar.jpg"
        };
        const homeMarket = CHART_MARKET_CONFIG[lang] || CHART_MARKET_CONFIG.all;

        let html = `
            <!-- Hero Banner -->
            <div class="omonk-hero-banner" id="omonkHeroBanner">
                <div class="hero-bg-img-wrap">
                    <img src="assets/hero_banner.jpg" alt="Good Music Brighter Days" class="hero-bg-img">
                    <div class="hero-gradient-overlay"></div>
                </div>
                <div class="hero-body-content">
                    <div class="hero-badge-row">
                        <span class="hero-presents-badge">OMONK PRESENTS</span>
                        <span class="hero-audio-spec-pill mono-spec">320 kbps AAC • -16 LUFS • Studio DSP</span>
                    </div>
                    <h1 class="hero-title-white">Good Music</h1>
                    <h1 class="hero-title-gradient">Brighter Days</h1>
                    <p class="hero-tagline-text">Feel every note..</p>
                    <div class="hero-action-row">
                        <button class="hero-play-now-btn" id="heroPlayNowBtn" title="Play Top Hit Now">
                            <span class="hero-play-triangle">▶</span>
                            <span>Play Now</span>
                        </button>
                    </div>
                </div>
                <div class="hero-script-watermark">Feel every note..</div>
                <div class="hero-dots-indicator">
                    <span class="hero-dot active"></span>
                    <span class="hero-dot"></span>
                    <span class="hero-dot"></span>
                </div>
            </div>

            <!-- Category Filters Row -->
            <div class="category-filters-row">
                <button class="cat-pill-btn active" data-cat="all">All</button>
                <button class="cat-pill-btn" data-cat="trending"><span class="cat-emoji">🔥</span> Trending</button>
                <button class="cat-pill-btn" data-cat="music"><span class="cat-emoji">🎵</span> Music</button>
                <button class="cat-pill-btn" data-cat="podcasts"><span class="cat-emoji">🎙️</span> Podcasts</button>
                <button class="cat-pill-btn" data-cat="discovery"><span class="cat-emoji">✨</span> Smart Discovery</button>
                            </div>

            <!-- For You Section (6 Horizontally Aligned Cards) -->
            <section class="omonk-shelf-section">
                <div class="omonk-shelf-header">
                    <h2 class="omonk-shelf-title">For You</h2>
                    <button class="omonk-see-all-btn" id="seeAllForYouBtn">
                        <span>See All</span>
                        <span class="chevron">›</span>
                    </button>
                </div>
                <div class="for-you-cards-grid">
                    <div class="for-you-card" data-foryou-query="latest songs" data-foryou-title="Latest Releases">
                        <div class="for-you-art-wrap">
                            <img class="for-you-art-img" src="assets/foryou_latest_tamil.jpg" alt="Latest Releases" loading="lazy">
                            <button class="for-you-hover-play" title="Play">▶</button>
                        </div>
                        <div class="for-you-card-title">Latest Releases</div>
                        <div class="for-you-card-sub">Fresh music drops</div>
                    </div>

                    <div class="for-you-card" data-foryou-query="release radar" data-foryou-title="Release Radar">
                        <div class="for-you-art-wrap">
                            <img class="for-you-art-img" src="assets/foryou_radar.jpg" alt="Release Radar" loading="lazy">
                            <button class="for-you-hover-play" title="Play">▶</button>
                        </div>
                        <div class="for-you-card-title">Release Radar</div>
                        <div class="for-you-card-sub">Latest hits for you</div>
                    </div>

                    <div class="for-you-card" data-foryou-query="fresh finds" data-foryou-title="Fresh Finds">
                        <div class="for-you-art-wrap">
                            <img class="for-you-art-img" src="assets/foryou_finds.jpg" alt="Fresh Finds" loading="lazy">
                            <button class="for-you-hover-play" title="Play">▶</button>
                        </div>
                        <div class="for-you-card-title">Fresh Finds</div>
                        <div class="for-you-card-sub">Indie sounds &amp; more</div>
                    </div>

                    <div class="for-you-card" data-foryou-query="top 50" data-foryou-title="Top 50 Hits">
                        <div class="for-you-art-wrap">
                            <img class="for-you-art-img" src="assets/foryou_tamil50.jpg" alt="Top 50 Hits" loading="lazy">
                            <button class="for-you-hover-play" title="Play">▶</button>
                        </div>
                        <div class="for-you-card-title">Top 50 Hits</div>
                        <div class="for-you-card-sub">Most played tracks</div>
                    </div>

                    <div class="for-you-card" data-foryou-query="mood mixes" data-foryou-title="Mood Mixes">
                        <div class="for-you-art-wrap">
                            <img class="for-you-art-img" src="assets/foryou_mood.jpg" alt="Mood Mixes" loading="lazy">
                            <button class="for-you-hover-play" title="Play">▶</button>
                        </div>
                        <div class="for-you-card-title">Mood Mixes</div>
                        <div class="for-you-card-sub">Music for every mood</div>
                    </div>

                    <div class="for-you-card" data-foryou-query="chill vibes" data-foryou-title="Chill Vibes">
                        <div class="for-you-art-wrap">
                            <img class="for-you-art-img" src="assets/foryou_chill.jpg" alt="Chill Vibes" loading="lazy">
                            <button class="for-you-hover-play" title="Play">▶</button>
                        </div>
                        <div class="for-you-card-title">Chill Vibes</div>
                        <div class="for-you-card-sub">Relax and unwind</div>
                    </div>

                    <div class="for-you-card" data-foryou-query="daily mix" data-foryou-title="Daily Mix 1">
                        <div class="for-you-art-wrap">
                            <img class="for-you-art-img" src="assets/foryou_friday.jpg" alt="Daily Mix 1" loading="lazy">
                            <button class="for-you-hover-play" title="Play">▶</button>
                        </div>
                        <div class="for-you-card-title">Daily Mix 1</div>
                        <div class="for-you-card-sub">High-energy selections</div>
                    </div>

                    <div class="for-you-card" data-foryou-query="discover weekly" data-foryou-title="Discover Weekly">
                        <div class="for-you-art-wrap">
                            <img class="for-you-art-img" src="assets/artists/ar_rahman.jpg" alt="Discover Weekly" loading="lazy">
                            <button class="for-you-hover-play" title="Play">▶</button>
                        </div>
                        <div class="for-you-card-title">Discover Weekly</div>
                        <div class="for-you-card-sub">Acoustic radar picks</div>
                    </div>
                </div>
            </section>

            <!-- Platform Highlight Card (Mobile Shells: Android Studio APK vs iPhone Studio DSP & Piano Roll) -->
            <section class="platform-highlight-section">
                <div class="platform-highlight-card platform-card-android">
                    <div class="platform-card-badge">ANDROID EDITION</div>
                    <div class="platform-card-body">
                        <div class="platform-card-info">
                            <h3 class="platform-card-title">Android Studio APK</h3>
                            <p class="platform-card-spec mono-spec">32-bit DSP &amp; Offline Cache</p>
                        </div>
                        <a href="/downloads/omonk-android.apk" download="omonk-android.apk" class="platform-card-cta" id="mobileAndroidInstallBtn">Install</a>
                    </div>
                </div>
                <div class="platform-highlight-card platform-card-iphone">
                    <div class="platform-card-badge">IPHONE STUDIO</div>
                    <div class="platform-card-body">
                        <div class="platform-card-info">
                            <h3 class="platform-card-title">Studio DSP &amp; Piano Roll</h3>
                            <p class="platform-card-spec mono-spec">-16 LUFS • D Minor • 104 BPM</p>
                        </div>
                        <button type="button" class="platform-card-cta" id="mobileIphoneStudioBtn">Open</button>
                    </div>
                </div>
            </section>

            <!-- Trending in Omonk Section (3 columns x 2 rows) -->
            <section class="omonk-shelf-section">
                <div class="omonk-shelf-header">
                    <h2 class="omonk-shelf-title">Trending in Omonk</h2>
                    <button class="omonk-see-all-btn" id="seeAllTrendingBtn">
                        <span>See All</span>
                        <span class="chevron">›</span>
                    </button>
                </div>
                <div class="trending-horizontal-grid">
                    <div class="trending-h-card" data-trend-query="studio cream" data-trend-title="Studio Cream">
                        <img class="trending-h-thumb" src="assets/foryou_radar.jpg" alt="Studio Cream">
                        <div class="trending-h-info">
                            <div class="trending-h-title">Studio Cream</div>
                            <div class="trending-h-sub">Top Lossless Master Tracks</div>
                        </div>
                        <button class="trending-h-play" title="Play">▶</button>
                    </div>

                    <div class="trending-h-card" data-trend-query="hot hits" data-trend-title="Hot Hits">
                        <img class="trending-h-thumb" src="assets/foryou_finds.jpg" alt="Hot Hits">
                        <div class="trending-h-info">
                            <div class="trending-h-title">Hot Hits</div>
                            <div class="trending-h-sub">Chartbusters &amp; Viral Drops</div>
                        </div>
                        <button class="trending-h-play" title="Play">▶</button>
                    </div>

                    <div class="trending-h-card" data-trend-query="dance party" data-trend-title="Daily Mix 1">
                        <img class="trending-h-thumb" src="assets/foryou_friday.jpg" alt="Daily Mix 1">
                        <div class="trending-h-info">
                            <div class="trending-h-title">Daily Mix 1</div>
                            <div class="trending-h-sub">High-Energy Party Mix</div>
                        </div>
                        <button class="trending-h-play" title="Play">▶</button>
                    </div>

                    <div class="trending-h-card" data-trend-query="dance hits" data-trend-title="00s Dance Hits">
                        <img class="trending-h-thumb" src="assets/foryou_mood.jpg" alt="00s Dance Hits">
                        <div class="trending-h-info">
                            <div class="trending-h-title">00s Dance Hits</div>
                            <div class="trending-h-sub">Throwback Nostalgic Grooves</div>
                        </div>
                        <button class="trending-h-play" title="Play">▶</button>
                    </div>

                    <div class="trending-h-card" data-trend-query="romantic melodies" data-trend-title="Romantic Melodies">
                        <img class="trending-h-thumb" src="assets/foryou_chill.jpg" alt="Romantic Melodies">
                        <div class="trending-h-info">
                            <div class="trending-h-title">Romantic Melodies</div>
                            <div class="trending-h-sub">Soulful Acoustic Love Songs</div>
                        </div>
                        <button class="trending-h-play" title="Play">▶</button>
                    </div>

                    <div class="trending-h-card" data-trend-query="evergreen romance" data-trend-title="Evergreen Romance">
                        <img class="trending-h-thumb" src="assets/artists/anirudh.jpg" alt="Evergreen Romance">
                        <div class="trending-h-info">
                            <div class="trending-h-title">Evergreen Romance</div>
                            <div class="trending-h-sub">Evergreen Heart Melodies</div>
                        </div>
                        <button class="trending-h-play" title="Play">▶</button>
                    </div>
                </div>
            </section>

            <!-- Charts by Time Section -->
            <section style="margin-top: 18px;">
                <div class="section-header" style="margin-bottom: 12px;">
                    <div class="section-title-wrap">
                        <h2 class="section-title">📊 Charts by Time</h2>
                        <span class="section-subtitle">Real-time streaming charts & velocity rankings</span>
                    </div>
                </div>
                <div class="charts-filter-chips">
                    <button class="charts-chip-btn active" data-charts-filter="daily">
                        <span class="chip-flame">🔥</span> Daily Hits <span class="trending-badge">Trending</span>
                    </button>
                    <button class="charts-chip-btn" data-charts-filter="weekly">
                        <span class="chip-flame">⚡</span> Weekly Hits <span class="trending-badge">Trending</span>
                    </button>
                    <button class="charts-chip-btn" data-charts-filter="monthly">
                        <span class="chip-flame">🏆</span> Monthly Hits <span class="trending-badge">Top 50</span>
                    </button>
                </div>
                <div class="chart-market-bar home-chart-markets" role="tablist" aria-label="Hit Chart Markets">
                    ${PRIMARY_CHART_MARKETS.map(code => {
                        const m = CHART_MARKET_CONFIG[code];
                        return `<button type="button" class="chart-market-pill ${lang === code ? 'active' : ''}" data-home-chart-lang="${code}">${m.emoji} ${m.label}</button>`;
                    }).join('')}
                    <button type="button" class="chart-market-pill chart-market-more-btn" id="openFullChartsFromHomeBtn">All Hit Charts ›</button>
                </div>
            </section>

            <!-- Artist Wise Shelf (Spotlight) -->
            ${artists.length > 0 ? `
            <section>
                <div class="section-header">
                    <div class="section-title-wrap">
                        <h2 class="section-title">🧑‍🎤 Artist Wise • Popular Artists</h2>
                        <span class="section-subtitle">Browse full discographies and hit tracks by artist</span>
                    </div>
                    <button class="btn-chip" id="viewAllArtistsBtn">View All Artists →</button>
                </div>
                <div class="artist-shelf">
                    ${artists.map(a => `
                        <div class="artist-shelf-item" data-artist-id="${escapeHtml(a.id)}">
                            <img class="artist-shelf-avatar" src="${escapeHtml(sanitizeUrl(a.avatar, 'icon-512.png'))}" alt="${escapeHtml(a.name)}" loading="lazy" data-fallback-src="icon-512.png">
                            <span class="artist-shelf-name">${escapeHtml(a.name)}</span>
                        </div>
                    `).join('')}
                </div>
            </section>
            ` : ''}

            <!-- Track List / Songs -->
            <section style="margin-top: 20px;">
                <div class="section-header">
                    <div class="section-title-wrap">
                        <h2 class="section-title" id="homeChartSectionTitle">🔥 Daily Hits • Live Sync</h2>
                        <span class="section-subtitle" id="homeChartSectionSub">${escapeHtml(homeMarket.spotifyName)} — ${escapeHtml(homeMarket.subtitle)}</span>
                    </div>
                    <div class="home-live-sync-pill mono-spec" id="homeLiveSyncBadge">
                        <span class="live-dot"></span>
                        <span>320 kbps AAC</span>
                    </div>
                </div>
                <div class="track-table-header">
                    <div class="th-num">#</div>
                    <div class="th-title">Title</div>
                    <div class="th-album">Album</div>
                    <div class="th-quality">Format</div>
                    <div class="th-duration">Time</div>
                    <div class="th-actions"></div>
                </div>
                <div class="track-list" id="homeTrackList">
                    ${renderTrackRowsHtml(dailyTracks)}
                </div>
            </section>
        `;

        contentScroll.innerHTML = html;

        // Hero Play Now button
        document.getElementById('heroPlayNowBtn')?.addEventListener('click', () => {
            const trackToPlay = dailyTracks[0] || heroTrack;
            AudioPlayer.playTrack(trackToPlay, dailyTracks.length > 0 ? dailyTracks : [trackToPlay], 0, true);
        });

        // iPhone Studio DSP & Piano Roll quick open button
        document.getElementById('mobileIphoneStudioBtn')?.addEventListener('click', () => {
            const pianoBtn = document.getElementById('openPianoBtn');
            if (pianoBtn) pianoBtn.click();
            else openAudioStudioModal();
        });

        // Category Filter buttons
        document.querySelectorAll('.cat-pill-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.cat-pill-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                const cat = btn.getAttribute('data-cat');
                if (cat === 'trending') renderView('daily-hits');
                else if (cat === 'music') renderView('browse');
                else if (cat === 'podcasts') renderView('podcasts');
                else if (cat === 'discovery') renderView('discover');
                
            });
        });

        // For You Cards
        document.querySelectorAll('.for-you-card').forEach(card => {
            card.addEventListener('click', async (e) => {
                const query = card.getAttribute('data-foryou-query');
                const title = card.getAttribute('data-foryou-title');
                showToast(`Loading: ${title}`, '▶️');
                try {
                    if (query === 'discover weekly') {
                        const res = await fetch(`${API_PREFIX}/api/charts?type=weekly&lang=all&resolve=false`);
                        const data = await res.json();
                        const pool = data.tracks || [];
                        const mixes = window.SpotifyEngine ? window.SpotifyEngine.generateDailyMixes(pool) : {};
                        const dw = mixes?.discoverWeekly?.tracks?.length ? mixes.discoverWeekly.tracks : pool;
                        if (dw.length > 0) {
                            AudioPlayer.playTrack(dw[0], dw, 0, true);
                            showToast(`Playing Discover Weekly (${dw.length} tracks)`, '✨');
                            return;
                        }
                    }
                    if (query === 'daily mix') {
                        const pool = dailyTracks.length ? dailyTracks : (window.AllSongPool || []);
                        const mixes = window.SpotifyEngine ? window.SpotifyEngine.generateDailyMixes(pool) : {};
                        const m1 = mixes?.mix1?.tracks?.length ? mixes.mix1.tracks : pool;
                        if (m1.length > 0) {
                            AudioPlayer.playTrack(m1[0], m1, 0, true);
                            showToast(`Playing Daily Mix 1`, '🎧');
                            return;
                        }
                    }
                    if (query === 'top 50') {
                        const res = await fetch(`${API_PREFIX}/api/charts?type=daily&lang=all&resolve=false`);
                        const data = await res.json();
                        if (data.tracks && data.tracks.length > 0) {
                            AudioPlayer.playTrack(data.tracks[0], data.tracks, 0, true);
                            showToast(`Playing ${title || 'Top 50 Hits'}`, '🔥');
                            return;
                        }
                    }

                    let searchQuery = query;
                    if (query === 'latest songs') searchQuery = 'latest trending hit songs';
                    else if (query === 'release radar') searchQuery = 'new hit songs';
                    else if (query === 'new music friday') searchQuery = 'new trending songs';
                    else if (query === 'fresh finds') searchQuery = 'indie pop hits';
                    else if (query === 'mood mixes') searchQuery = 'feel good melodies acoustic';
                    else if (query === 'chill vibes') searchQuery = 'chill lofi melodies';

                    const res = await fetch(`${API_PREFIX}/api/search?q=${encodeURIComponent(searchQuery)}&limit=20`);
                    const data = await res.json();
                    if (data.results && data.results.length > 0) {
                        AudioPlayer.playTrack(data.results[0], data.results, 0, true);
                    }
                } catch (e) {
                    console.warn('For you playback error:', e);
                    renderView('daily-hits');
                }
            });
        });

        document.getElementById('seeAllForYouBtn')?.addEventListener('click', () => {
            renderView('browse');
        });

        // Trending Horizontal Cards
        document.querySelectorAll('.trending-h-card').forEach(card => {
            card.addEventListener('click', async () => {
                const query = card.getAttribute('data-trend-query');
                const title = card.getAttribute('data-trend-title');
                showToast(`Playing: ${title}`, '🔥');
                try {
                    let searchQuery = query;
                    if (query === 'studio cream') {
                        searchQuery = 'top lossless master hits';
                    } else if (query === 'hot hits') {
                        searchQuery = 'viral trending songs';
                    } else if (query === 'dance party') {
                        searchQuery = 'dance party hits';
                    } else if (query === 'dance hits') {
                        searchQuery = '00s dance throwback hits';
                    } else if (query === 'romantic melodies') {
                        searchQuery = 'soulful romantic melodies';
                    } else if (query === 'evergreen romance') {
                        searchQuery = 'evergreen love melodies';
                    } else if (query === 'katchi sera hits') {
                        searchQuery = 'sai abhyankkar songs';
                    } else if (query === 'anirudh rockstar') {
                        searchQuery = 'anirudh ravichander hits';
                    } else if (query === 'ar rahman classics') {
                        searchQuery = 'ar rahman hits';
                    }

                    const res = await fetch(`${API_PREFIX}/api/search?q=${encodeURIComponent(searchQuery)}&limit=20`);
                    const data = await res.json();
                    if (data.results && data.results.length > 0) {
                        AudioPlayer.playTrack(data.results[0], data.results, 0, true);
                    }
                } catch (e) {
                    renderView('daily-hits');
                }
            });
        });

        document.getElementById('seeAllTrendingBtn')?.addEventListener('click', () => {
            renderView('daily-hits');
        });

        async function reloadHomeCharts(timeframe, marketCode) {
            activeHomeTf = timeframe || activeHomeTf || 'daily';
            currentChartLang = marketCode || currentChartLang || 'all';
            const market = CHART_MARKET_CONFIG[currentChartLang] || CHART_MARKET_CONFIG.all;
            const titleEl = document.getElementById('homeChartSectionTitle');
            const subEl = document.getElementById('homeChartSectionSub');
            const tfLabel = activeHomeTf === 'daily' ? 'Daily' : activeHomeTf === 'weekly' ? 'Weekly' : 'Monthly';
            if (titleEl) titleEl.textContent = `${market.emoji} ${tfLabel} Hits • Live Sync`;
            if (subEl) subEl.textContent = market.subtitle;

            const trackListEl = document.getElementById('homeTrackList');
            if (!trackListEl) return;
            trackListEl.innerHTML = '<div style="text-align: center; padding: 24px;"><div class="pulse-loader"></div></div>';
            try {
                const res = await fetch(`${API_PREFIX}/api/charts?type=${encodeURIComponent(activeHomeTf)}&lang=${encodeURIComponent(currentChartLang)}&resolve=false&_t=${Date.now()}`);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                const tracks = (Array.isArray(data.tracks) && data.tracks.length)
                    ? data.tracks
                    : await getEmbeddedChartTracks(activeHomeTf, currentChartLang);
                setActiveViewSongs(tracks);
                trackListEl.innerHTML = renderTrackRowsHtml(tracks);
                bindTrackRowEvents(tracks);
            } catch (e) {
                const fallbackTracks = await getEmbeddedChartTracks(activeHomeTf, currentChartLang);
                const list = fallbackTracks.length ? fallbackTracks : dailyTracks;
                setActiveViewSongs(list);
                trackListEl.innerHTML = renderTrackRowsHtml(list);
                bindTrackRowEvents(list);
            }
        }

        // Charts by time listeners - updates dashboard table immediately in-place
        document.querySelectorAll('[data-charts-filter]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-charts-filter]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                reloadHomeCharts(btn.getAttribute('data-charts-filter') || 'daily', currentChartLang);
            });
        });

        // Home Chart Market pills
        document.querySelectorAll('[data-home-chart-lang]').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-home-chart-lang]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                reloadHomeCharts(activeHomeTf, btn.getAttribute('data-home-chart-lang') || 'all');
            });
        });

        document.getElementById('openFullChartsFromHomeBtn')?.addEventListener('click', () => {
            renderView('daily-hits');
        });

        // View all artists
        document.getElementById('viewAllArtistsBtn')?.addEventListener('click', () => renderView('artists'));

        // Artist shelf click
        document.querySelectorAll('.artist-shelf-item').forEach(item => {
            item.addEventListener('click', () => {
                const artistId = item.getAttribute('data-artist-id');
                renderView('artist-detail', artistId);
            });
        });

        bindTrackRowEvents(dailyTracks);
    }

    // 3B. Artist Wise View (Full Catalog)
    async function renderArtistsView() {
        let artists = [];
        try {
            const res = await fetch(`${API_PREFIX}/api/artists?lang=all`);
            const data = await res.json();
            artists = data.artists || [];
        } catch (e) {
            console.error('Artists fetch error:', e);
        }

        let html = `
            <div class="section-header">
                <div class="section-title-wrap">
                    <h1 class="section-title">🧑‍🎤 Artist Wise Catalog</h1>
                    <span class="section-subtitle">Explore top musicians, composers, and vocalists with curated discographies</span>
                </div>
            </div>

            <!-- Artists Grid -->
            <div class="artist-grid">
                ${artists.map(a => `
                    <div class="artist-card" data-artist-id="${escapeHtml(String(a.id || ''))}">
                        <div class="artist-avatar-wrap">
                            <img class="artist-avatar-img" src="${escapeHtml(sanitizeUrl(a.avatar, 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500'))}" alt="${escapeHtml(a.name || 'Artist')}" loading="lazy" data-fallback-src="https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500">
                            <button class="artist-card-play" data-play-artist="${escapeHtml(String(a.id || ''))}" title="Play Top Hits">▶</button>
                        </div>
                        <div class="artist-info">
                            <div class="artist-name">${escapeHtml(a.name || 'Artist')}</div>
                            <div class="artist-role">${escapeHtml(a.role || 'Artist')}</div>
                            <div class="artist-listeners">${escapeHtml(String(a.monthlyListeners || '1M+'))} monthly listeners • ${(a.tracks || []).length} tracks</div>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;

        contentScroll.innerHTML = html;

        // Click card to open detail
        document.querySelectorAll('.artist-card').forEach(card => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('.artist-card-play')) return;
                const aId = card.getAttribute('data-artist-id');
                renderView('artist-detail', aId);
            });
        });

        // Click play button on card
        document.querySelectorAll('.artist-card-play').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const aId = btn.getAttribute('data-play-artist');
                const artist = artists.find(a => a.id === aId);
                if (artist && artist.tracks.length > 0) {
                    AudioPlayer.playTrack(artist.tracks[0], artist.tracks, 0, true);
                    showToast(`Playing ${artist.name} Top Hits`, '▶️');
                }
            });
        });
    }

    // 3C. Artist Detail Page
    async function renderArtistDetailView(artistId) {
        let artist = null;
        try {
            const res = await fetch(`${API_PREFIX}/api/artist?id=${encodeURIComponent(artistId)}`);
            const data = await res.json();
            if (data.success) {
                artist = data.artist;
            }
        } catch (e) {
            console.error('Artist detail fetch error:', e);
        }

        if (!artist) {
            contentScroll.innerHTML = `
                <div style="text-align: center; padding: 60px;">
                    <h2>Artist Not Found</h2>
                    <button class="btn-chip primary" id="backToArtistsBtn" style="margin-top: 16px;">← Back to Artists</button>
                </div>
            `;
            document.getElementById('backToArtistsBtn')?.addEventListener('click', () => renderView('artists'));
            return;
        }

        const tracks = artist.tracks || [];
        setActiveViewSongs(tracks);

        let html = `
            <button class="btn-chip" id="backToArtistsBtn" style="margin-bottom: 14px; width: fit-content;">← Back to All Artists</button>

            <!-- Artist Profile Header -->
            <div class="artist-profile-header">
                <img class="artist-profile-avatar" src="${escapeHtml(sanitizeUrl(artist.avatar, 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500'))}" alt="${escapeHtml(artist.name)}" data-fallback-src="https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500">
                <div class="artist-profile-details">
                    <span class="artist-verified-pill">✓ Verified Artist</span>
                    <h1 class="artist-profile-name">${escapeHtml(artist.name)}</h1>
                    <div class="artist-profile-meta">${escapeHtml(artist.role || 'Composer / Music Director')} • ${escapeHtml(artist.monthlyListeners || '15M+')} monthly listeners • ${tracks.length} Discography Tracks</div>
                    <div class="artist-profile-actions">
                        <button class="btn-hero play" id="playArtistAllBtn">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                            Play All Songs
                        </button>
                        <button class="btn-hero secondary" id="shuffleArtistAllBtn">
                            🔀 Shuffle & Play
                        </button>
                        <button class="btn-hero secondary" id="downloadArtistAllBtn">⬇ Download All</button>
                    </div>
                </div>
            </div>

            <!-- Artist Tracklist -->
            <section style="margin-top: 24px;">
                <div class="section-header" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
                    <div class="section-title-wrap">
                        <h2 class="section-title" style="margin: 0;">Popular Tracks • High-Bitrate Catalog</h2>
                        <span class="section-subtitle">Top master tracks by ${artist.name} (${tracks.length} Songs)</span>
                    </div>
                    <div class="section-header-actions" style="display: flex; gap: 8px;">
                        <button class="btn-chip primary" id="artistSectionPlayAllBtn" style="padding: 7px 18px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; border-radius: 20px; cursor: pointer;">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                            Play All
                        </button>
                        <button class="btn-chip" id="artistSectionShuffleBtn" style="padding: 7px 14px; font-weight: 600; background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); border-radius: 20px; cursor: pointer;">
                            🔀 Shuffle
                        </button>
                    </div>
                </div>
                <div class="track-table">
                    ${renderTrackRowsHtml(tracks)}
                </div>
            </section>
        `;

        contentScroll.innerHTML = html;

        const startArtistPlayAll = () => {
            if (tracks.length > 0) {
                AudioPlayer.isShuffled = false;
                const shuffleBtn = document.getElementById('shuffleBtn');
                if (shuffleBtn) shuffleBtn.classList.remove('active');
                AudioPlayer.playTrack(tracks[0], tracks, 0, true);
                showToast(`Playing all songs by ${artist.name}`, '▶️');
            }
        };

        const startArtistShuffle = () => {
            if (tracks.length > 0) {
                AudioPlayer.isShuffled = true;
                AudioPlayer.isSequentialContext = true;
                AudioPlayer.currentContext = 'playlist';
                const shuffleBtn = document.getElementById('shuffleBtn');
                if (shuffleBtn) shuffleBtn.classList.add('active');
                const shuffled = shuffleArray(tracks);
                AudioPlayer.playTrack(shuffled[0], shuffled, 0, true);
                showToast(`Shuffling songs by ${artist.name}`, '🔀');
            }
        };

        document.getElementById('backToArtistsBtn')?.addEventListener('click', () => renderView('artists'));
        document.getElementById('playArtistAllBtn')?.addEventListener('click', startArtistPlayAll);
        document.getElementById('artistSectionPlayAllBtn')?.addEventListener('click', startArtistPlayAll);
        document.getElementById('shuffleArtistAllBtn')?.addEventListener('click', startArtistShuffle);
        document.getElementById('artistSectionShuffleBtn')?.addEventListener('click', startArtistShuffle);

        document.getElementById('downloadArtistAllBtn')?.addEventListener('click', async () => {
            showToast(`Downloading all ${tracks.length} tracks by ${artist.name}...`, '⬇️');
            for (const t of tracks) {
                try {
                    await OfflineEngine.downloadTrackToOfflineDB(t);
                } catch (e) {
                    console.warn('Batch artist download error:', e);
                }
            }
            showToast(`All tracks by ${artist.name} downloaded!`, '💾');
        });

        bindTrackRowEvents(tracks);
    }

    let embeddedChartDataPromise;
    async function getEmbeddedChartTracks(type, lang = 'all') {
        try {
            embeddedChartDataPromise ||= fetch('chartsData.json').then(response => response.ok ? response.json() : null);
            const catalog = await embeddedChartDataPromise;
            let tracks = [];
            if (!lang || lang === 'all') {
                const chartsByLang = catalog?.charts || {};
                const buckets = Object.values(chartsByLang)
                    .map(group => Array.isArray(group?.[type]) ? group[type] : [])
                    .filter(arr => arr.length > 0);
                const seen = new Set();
                const maxLen = buckets.reduce((m, b) => Math.max(m, b.length), 0);
                for (let i = 0; i < maxLen && tracks.length < 60; i++) {
                    for (const bucket of buckets) {
                        const track = bucket[i];
                        if (!track) continue;
                        const key = String(track.id || `${track.title}::${track.artist}`);
                        if (seen.has(key)) continue;
                        seen.add(key);
                        tracks.push(track);
                        if (tracks.length >= 60) break;
                    }
                }
            } else {
                tracks = catalog?.charts?.[lang]?.[type] || [];
                if (!tracks.length && lang === 'global') {
                    const globalSources = ['english', 'spanish', 'kpop', 'hindi', 'tamil', 'telugu'];
                    const buckets = globalSources
                        .map(c => Array.isArray(catalog?.charts?.[c]?.[type]) ? catalog.charts[c][type] : [])
                        .filter(arr => arr.length > 0);
                    const seen = new Set();
                    const maxLen = buckets.reduce((m, b) => Math.max(m, b.length), 0);
                    for (let i = 0; i < maxLen && tracks.length < 40; i++) {
                        for (const bucket of buckets) {
                            const track = bucket[i];
                            if (!track) continue;
                            const key = String(track.id || `${track.title}::${track.artist}`);
                            if (seen.has(key)) continue;
                            seen.add(key);
                            tracks.push(track);
                            if (tracks.length >= 40) break;
                        }
                    }
                }
                if (!tracks.length) {
                    tracks = catalog?.charts?.tamil?.[type] || [];
                }
            }
            return tracks.map(track => ({ ...track, streamUrl: track.streamUrl || track.url || '' }));
        } catch (error) {
            console.warn('[Charts] Bundled chart catalog unavailable:', error);
            return [];
        }
    }

    // 3D. Hits Charts View (Daily, Weekly, Monthly + Spotify-Style Hit Markets)
    async function renderHitsView() {
        const activeLang = (currentChartLang || 'all').toLowerCase();
        const market = CHART_MARKET_CONFIG[activeLang] || CHART_MARKET_CONFIG.all;

        let hits = [];
        try {
            const res = await fetch(`${API_PREFIX}/api/charts?type=${encodeURIComponent(currentChartType)}&lang=${encodeURIComponent(activeLang)}&resolve=false&_t=${Date.now()}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            hits = Array.isArray(data.tracks) ? data.tracks : [];
            if (!hits.length) hits = await getEmbeddedChartTracks(currentChartType, activeLang);
            setActiveViewSongs(hits);
        } catch (e) {
            console.error('Hits fetch error:', e);
            hits = await getEmbeddedChartTracks(currentChartType, activeLang);
            setActiveViewSongs(hits);
        }

        const coverArt = (hits[0] && (hits[0].artwork || hits[0].image)) || 'icon-512.png';
        const tfLabel = currentChartType === 'daily' ? 'Daily' : currentChartType === 'weekly' ? 'Weekly' : 'Monthly';

        let html = `
            <div class="spotify-chart-hero" style="background: ${market.gradient};">
                <div class="spotify-chart-cover-wrap">
                    <img class="spotify-chart-cover" src="${escapeHtml(sanitizeUrl(coverArt, 'icon-512.png'))}" alt="${escapeHtml(market.spotifyName)}" data-fallback-src="icon-512.png">
                    <span class="spotify-chart-cover-tag">${escapeHtml(market.badge)}</span>
                </div>
                <div class="spotify-chart-meta">
                    <span class="spotify-chart-verified">✓ OFFICIAL HIT CHARTS • STUDIO AUDIO</span>
                    <h1 class="spotify-chart-title">${market.emoji} ${escapeHtml(market.spotifyName)} (${tfLabel})</h1>
                    <p class="spotify-chart-desc">${escapeHtml(market.subtitle)}</p>
                    <div class="spotify-chart-stats">Omonk Charts • ${hits.length} tracks • 320 kbps AAC</div>
                </div>
            </div>

            <!-- Spotify-Style Hit Chart Market Switcher (Tamil, English, Telugu, Hindi, Global & More) -->
            <div class="chart-market-bar" role="tablist" aria-label="Chart Markets">
                ${ALL_CHART_MARKETS.map(code => {
                    const m = CHART_MARKET_CONFIG[code];
                    return `<button type="button" class="chart-market-pill ${activeLang === code ? 'active' : ''}" data-chart-lang="${code}">${m.emoji} ${m.label}</button>`;
                }).join('')}
            </div>

            <div class="section-header" style="margin-bottom: 12px;">
                <div class="section-title-wrap">
                    <h2 class="section-title">
                        ${currentChartType === 'daily' ? '⚡ Daily Hits' : currentChartType === 'weekly' ? '📈 Weekly Top Hits' : '🏆 Monthly Blockbuster Hits'}
                    </h2>
                    <span class="section-subtitle">${escapeHtml(market.label)} Top Charts • High-Bitrate Audio</span>
                </div>

                <!-- Timeframe Switcher Tabs -->
                <div class="chart-tabs">
                    <button class="chart-tab-btn ${currentChartType === 'daily' ? 'active' : ''}" data-chart-type="daily">Daily Hits</button>
                    <button class="chart-tab-btn ${currentChartType === 'weekly' ? 'active' : ''}" data-chart-type="weekly">Weekly Hits</button>
                    <button class="chart-tab-btn ${currentChartType === 'monthly' ? 'active' : ''}" data-chart-type="monthly">Monthly Hits</button>
                </div>
            </div>

            <!-- Action Banner -->
            <div class="hits-action-banner">
                <div class="hits-action-meta">
                    Showing ${hits.length} songs • ${escapeHtml(market.label)} • Studio DSP • Real-Time Sync
                </div>
                <div class="hits-action-buttons">
                    <button class="btn-chip primary" id="playAllHitsBtn">▶ Play All</button>
                    <button class="btn-chip" id="syncLiveHitsBtn" title="Actively synchronize live streaming charts">🔄 Sync ${currentChartType.toUpperCase()}</button>
                    <button class="btn-chip" id="downloadAllHitsBtn">⬇ Download All</button>
                </div>
            </div>

            <!-- Track List -->
            <div class="track-table">
                ${renderTrackRowsHtml(hits)}
            </div>
        `;

        contentScroll.innerHTML = html;

        // Chart market tab listeners
        document.querySelectorAll('[data-chart-lang]').forEach(btn => {
            btn.addEventListener('click', () => {
                currentChartLang = btn.getAttribute('data-chart-lang') || 'all';
                renderHitsView();
            });
        });

        // Chart type tab listeners
        document.querySelectorAll('[data-chart-type]').forEach(btn => {
            btn.addEventListener('click', () => {
                currentChartType = btn.getAttribute('data-chart-type');
                renderHitsView();
            });
        });

        // Live Active Sync Button (Shared single-flight lock; preserves playback)
        document.getElementById('syncLiveHitsBtn')?.addEventListener('click', () => {
            const btn = document.getElementById('syncLiveHitsBtn');
            const tfLabelUpper = currentChartType.toUpperCase();
            performManualChartSync({
                timeframe: currentChartType,
                lang: activeLang,
                buttonEl: btn,
                loadingHtml: '⏳ Syncing...',
                restoreHtml: `🔄 Sync ${tfLabelUpper}`,
                startToast: `Syncing ${market.label} ${currentChartType} hits...`
            });
        });

        // Play All & Download All
        document.getElementById('playAllHitsBtn')?.addEventListener('click', () => {
            if (hits.length > 0) {
                AudioPlayer.playTrack(hits[0], hits, 0, true);
                showToast(`Playing ${hits.length} ${market.label} ${currentChartType} hits`, '▶️');
            }
        });

        document.getElementById('downloadAllHitsBtn')?.addEventListener('click', async () => {
            showToast(`Downloading all ${hits.length} tracks to offline library...`, '⬇️');
            for (const t of hits) {
                try {
                    await OfflineEngine.downloadTrackToOfflineDB(t);
                } catch (e) {
                    console.warn('Batch download skip:', e);
                }
            }
            showToast('All chart tracks downloaded!', '💾');
        });

        bindTrackRowEvents(hits);
    }

    // 3E. Discover View - Section Header & Daily Mixes
    async function renderDiscoverView() {
        currentView = 'discover';
        const activeLang = 'all';
        let tracks = [];
        try {
            const res = await fetch(`${API_PREFIX}/api/charts?type=weekly&lang=${activeLang}&resolve=false&_t=${Date.now()}`);
            if (res.ok) {
                const data = await res.json();
                tracks = data.tracks || [];
            }
        } catch (e) {}

        if (tracks.length === 0 && window.AllSongPool && window.AllSongPool.length > 0) {
            tracks = window.AllSongPool;
        }

        const mixes = window.SpotifyEngine ? window.SpotifyEngine.generateDailyMixes(tracks) : {};
        const discoverWeekly = mixes.discoverWeekly ? mixes.discoverWeekly.tracks : tracks;
        const heroArtwork = (discoverWeekly[0] && discoverWeekly[0].artwork) || 'icon-512.png';

        let html = `
            <div class="section-header" style="margin-bottom: 16px;">
                <div class="section-title-wrap">
                    <h1 class="section-title">✨ Smart Discovery</h1>
                    <span class="section-subtitle">Curated Algorithmic Recommendations • Acoustic Radar & Personalized Mixes</span>
                </div>
            </div>

            <!-- Balanced Hero Banner with Mixtape Cover Art and Acoustic Radar Info -->
            <div class="hero-banner" style="background: linear-gradient(135deg, rgba(168, 85, 247, 0.35) 0%, rgba(6, 182, 212, 0.25) 50%, rgba(29, 185, 84, 0.2) 100%), var(--bg-surface); padding: 32px; border-radius: 20px; border: 1px solid rgba(168, 85, 247, 0.3); margin-bottom: 28px; box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45); display: flex; align-items: center; justify-content: flex-start; gap: 28px; flex-wrap: wrap;">
                <div style="position: relative; width: 140px; height: 140px; border-radius: 16px; overflow: hidden; flex-shrink: 0; box-shadow: 0 12px 28px rgba(0,0,0,0.6); background: linear-gradient(135deg, #a855f7, #06b6d4);">
                    <img src="${escapeHtml(sanitizeUrl(heroArtwork, 'icon-512.png'))}" alt="Discover Weekly" style="width: 100%; height: 100%; object-fit: cover;" data-fallback-src="icon-512.png">
                    <div style="position: absolute; bottom: 8px; right: 8px; background: rgba(0,0,0,0.75); backdrop-filter: blur(8px); padding: 3px 8px; border-radius: 12px; font-size: 10px; font-weight: 700; color: #a855f7; border: 1px solid rgba(168,85,247,0.4);">AI VIBE</div>
                </div>
                <div class="hero-info" style="gap: 10px; flex: 1; min-width: 260px;">
                    <span class="hero-tag" style="color: #c084fc; background: rgba(168, 85, 247, 0.22); border: 1px solid rgba(168, 85, 247, 0.4); display: inline-flex; align-items: center; gap: 6px;">
                        <span>✨</span> ACOUSTIC MATCHING RADAR
                    </span>
                    <h1 class="hero-title" style="margin: 0; font-size: 32px; font-weight: 800; letter-spacing: -0.5px;">Discover Weekly</h1>
                    <p class="hero-desc" style="margin: 0; color: var(--text-secondary); font-size: 14px; line-height: 1.5; max-width: 680px;">
                        Your weekly acoustic mixtape tailored dynamically using 5-dimensional audio features (tempo, energy, valence, danceability, and acousticness).
                    </p>
                    <div class="hero-cta" style="margin-top: 8px; display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
                        <button class="btn-hero play" id="playDiscoverWeeklyBtn" style="background: linear-gradient(135deg, #a855f7, #06b6d4); color: #fff; border: none; font-weight: 700; padding: 11px 24px; border-radius: 24px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 6px 18px rgba(168, 85, 247, 0.4);">
                            ▶ Play Discover Weekly
                        </button>
                        <button class="btn-chip" id="shuffleDiscoverWeeklyBtn" style="padding: 10px 18px; font-weight: 600; background: rgba(255, 255, 255, 0.08); border-color: rgba(255, 255, 255, 0.15);">
                            🔀 Shuffle Radar
                        </button>
                    </div>
                </div>
            </div>

            <!-- Algorithmic Daily Mixes Carousel -->
            <section style="margin-bottom: 32px;">
                <div class="section-header" style="margin-bottom: 14px;">
                    <div class="section-title-wrap">
                        <h2 class="section-title" style="font-size: 20px;">🎧 Daily Mixes • Auto-Categorized</h2>
                        <span class="section-subtitle">Continuously updated matching your taste and listening history</span>
                    </div>
                </div>
                <div class="card-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 18px;">
                    <div class="media-card" data-discover-mix="mix1" style="cursor: pointer;">
                        <div class="card-art-wrap">
                            <img src="${escapeHtml(sanitizeUrl((mixes.mix1?.tracks?.[0]?.artwork) || heroArtwork, 'icon-512.png'))}" alt="Daily Mix 1" class="card-art" data-fallback-src="icon-512.png">
                            <button class="play-btn-overlay" title="Play Mix 1">▶</button>
                        </div>
                        <div class="card-info">
                            <h3 class="card-title">Daily Mix 1</h3>
                            <p class="card-subtitle">⚡ High Energy & Upbeat Party Anthems</p>
                        </div>
                    </div>
                    <div class="media-card" data-discover-mix="mix2" style="cursor: pointer;">
                        <div class="card-art-wrap">
                            <img src="${escapeHtml(sanitizeUrl((mixes.mix2?.tracks?.[0]?.artwork) || heroArtwork, 'icon-512.png'))}" alt="Daily Mix 2" class="card-art" data-fallback-src="icon-512.png">
                            <button class="play-btn-overlay" title="Play Mix 2">▶</button>
                        </div>
                        <div class="card-info">
                            <h3 class="card-title">Daily Mix 2</h3>
                            <p class="card-subtitle">💖 Soulful Melodies & Warm Acoustics</p>
                        </div>
                    </div>
                    <div class="media-card" data-discover-mix="mix3" style="cursor: pointer;">
                        <div class="card-art-wrap">
                            <img src="${escapeHtml(sanitizeUrl((mixes.mix3?.tracks?.[0]?.artwork) || heroArtwork, 'icon-512.png'))}" alt="Daily Mix 3" class="card-art" data-fallback-src="icon-512.png">
                            <button class="play-btn-overlay" title="Play Mix 3">▶</button>
                        </div>
                        <div class="card-info">
                            <h3 class="card-title">Daily Mix 3</h3>
                            <p class="card-subtitle">🌙 Chill, Late Night & Acoustic Focus</p>
                        </div>
                    </div>
                </div>
            </section>

            <!-- Complete Tracklist -->
            <section>
                <div class="section-header" style="margin-bottom: 12px;">
                    <div class="section-title-wrap">
                        <h2 class="section-title">Tracklist (${discoverWeekly.length} Songs)</h2>
                        <span class="section-subtitle">Acoustic matching tracks in 320 kbps AAC with Studio DSP</span>
                    </div>
                </div>
                <div class="track-table">
                    ${renderTrackRowsHtml(discoverWeekly)}
                </div>
            </section>
        `;

        contentScroll.innerHTML = html;

        // Hero Play Button
        document.getElementById('playDiscoverWeeklyBtn')?.addEventListener('click', () => {
            if (discoverWeekly.length > 0) AudioPlayer.playTrack(discoverWeekly[0], discoverWeekly, 0, true);
        });

        // Hero Shuffle Button
        document.getElementById('shuffleDiscoverWeeklyBtn')?.addEventListener('click', () => {
            if (discoverWeekly.length > 0) {
                const shuffled = shuffleArray(discoverWeekly);
                AudioPlayer.playTrack(shuffled[0], shuffled, 0, true);
            }
        });

        // Mix Card Click Handlers
        contentScroll.querySelectorAll('[data-discover-mix]').forEach(card => {
            card.addEventListener('click', () => {
                const mixKey = card.getAttribute('data-discover-mix');
                const mObj = mixes[mixKey];
                if (mObj && mObj.tracks && mObj.tracks.length > 0) {
                    AudioPlayer.playTrack(mObj.tracks[0], mObj.tracks, 0, true);
                    showToast(`Playing ${mObj.title}`, '✨');
                }
            });
        });

        bindTrackRowEvents(discoverWeekly);
    }

    // 3F. Offline / Downloads View
    async function renderOfflineView() {
        const offlineTracks = await OfflineEngine.getOfflineTracks();
        const totalBytes = offlineTracks.reduce((acc, t) => acc + (t.fileSize || 0), 0);
        const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);

        let html = `
            <div class="section-header">
                <div class="section-title-wrap">
                    <h1 class="section-title">💾 Offline Music Library</h1>
                    <span class="section-subtitle">Play without internet • ${offlineTracks.length} saved songs (${totalMb} MB)</span>
                </div>
                <div style="display: flex; gap: 10px;">
                    <button class="btn-chip primary" id="playAllOfflineBtn" ${offlineTracks.length === 0 ? 'disabled' : ''}>▶ Play Offline</button>
                </div>
            </div>

            ${offlineTracks.length === 0 ? `
                <div style="text-align: center; padding: 60px 20px; background: var(--bg-card); border-radius: 16px; border: 1px solid var(--border-glass);">
                    <div style="font-size: 48px; margin-bottom: 12px;">📁</div>
                    <h3>No Offline Tracks Yet</h3>
                    <p style="color: var(--text-muted); font-size: 14px; max-width: 400px; margin: 8px auto 20px;">
                        Click the download button (⬇) on any song or chart to save it for zero-latency offline playback.
                    </p>
                    <button class="btn-chip primary" id="browseHitsShortcut">Browse Daily Hits</button>
                </div>
            ` : `
                <div class="track-table">
                    ${renderTrackRowsHtml(offlineTracks, true)}
                </div>
            `}
        `;

        contentScroll.innerHTML = html;

        document.getElementById('browseHitsShortcut')?.addEventListener('click', () => renderView('hits'));
        document.getElementById('playAllOfflineBtn')?.addEventListener('click', () => {
            if (offlineTracks.length > 0) AudioPlayer.playTrack(offlineTracks[0], offlineTracks, 0, true);
        });

        bindTrackRowEvents(offlineTracks, true);
    }

    // 3G. Library / Playlists View
    async function renderLibraryView() {
        const playlists = Importer.getPlaylists();

        let html = `
            <div class="section-header">
                <div class="section-title-wrap">
                    <h1 class="section-title">📚 Your Playlists & Collections</h1>
                    <span class="section-subtitle">${playlists.length} custom and imported playlists</span>
                </div>
                <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                    <button class="btn-chip primary neon-import-btn" id="createNewPlaylistHeaderBtn">➕ Create New Playlist</button>
                    <button class="btn-chip" id="importPlaylistHeaderBtn">📥 Import Playlist</button>
                </div>
            </div>

            <div class="card-grid">
                ${playlists.length === 0 ? `
                    <div style="grid-column: 1 / -1; text-align: center; padding: 48px; background: var(--bg-surface); border-radius: 16px; border: 1px dashed var(--border-subtle);">
                        <p style="font-size: 36px; margin-bottom: 8px;">📚</p>
                        <h3 style="color: #fff; margin-bottom: 6px;">No Playlists Created Yet</h3>
                        <p style="color: var(--text-muted); font-size: 14px; margin-bottom: 20px;">Build your custom playlist collections, multi-select songs anywhere, or import from Spotify & YouTube links.</p>
                        <div style="display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;">
                            <button class="btn-chip primary neon-import-btn" id="emptyCreatePlaylistBtn">➕ Create New Playlist</button>
                            <button class="btn-chip" id="emptyImportPlaylistBtn">📥 Import Playlist</button>
                        </div>
                    </div>
                ` : playlists.map(p => {
                    const safePlId = escapeHtml(String(p.id || ''));
                    const safePlName = escapeHtml(decodeHtmlEntities(p.name || 'Playlist'));
                    const safePlSource = escapeHtml(decodeHtmlEntities(p.source || 'Custom'));
                    const safePlArt = escapeHtml(sanitizeUrl(p.artwork, 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500'));
                    return `
                    <div class="media-card" data-playlist-id="${safePlId}" style="position: relative;">
                        <div class="card-cover-wrap" style="position: relative;">
                            <img class="card-img" src="${safePlArt}" alt="${safePlName}" loading="lazy" data-fallback-src="https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=500">
                            <button class="card-play-btn" data-play-pl="${safePlId}" title="Quick Play">▶</button>
                            <button class="card-delete-badge-btn" data-delete-pl="${safePlId}" title="Delete Playlist" style="position: absolute; top: 8px; right: 8px; width: 28px; height: 28px; border-radius: 50%; background: rgba(0,0,0,0.65); border: 1px solid rgba(255,255,255,0.18); color: #f87171; display: flex; align-items: center; justify-content: center; font-size: 13px; cursor: pointer; backdrop-filter: blur(6px); z-index: 5;">🗑️</button>
                        </div>
                        <div class="card-info">
                            <div class="card-title">${safePlName}</div>
                            <div class="card-subtitle">${(p.tracks || []).length} tracks • ${safePlSource}</div>
                        </div>
                    </div>
                `;
                }).join('')}
            </div>
        `;

        contentScroll.innerHTML = html;

        document.getElementById('createNewPlaylistHeaderBtn')?.addEventListener('click', () => {
            openCreatePlaylistModal();
        });
        document.getElementById('emptyCreatePlaylistBtn')?.addEventListener('click', () => {
            openCreatePlaylistModal();
        });
        document.getElementById('emptyImportPlaylistBtn')?.addEventListener('click', () => {
            importModal.classList.add('active');
        });
        document.getElementById('importPlaylistHeaderBtn')?.addEventListener('click', () => {
            importModal.classList.add('active');
        });

        // Click on playlist card -> Open Playlist Detail View to list songs!
        document.querySelectorAll('.media-card[data-playlist-id]').forEach(card => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('[data-play-pl]') || e.target.closest('[data-delete-pl]')) return;
                const plId = card.getAttribute('data-playlist-id');
                renderView('playlist-detail', plId);
            });
        });

        // Quick play button on playlist card (Sequential playlist mode)
        document.querySelectorAll('[data-play-pl]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const plId = btn.getAttribute('data-play-pl');
                const pl = Importer.getPlaylistById(plId);
                if (pl && pl.tracks.length > 0) {
                    AudioPlayer.playTrack(pl.tracks[0], pl.tracks, 0, true);
                    showToast(`Playing ${pl.name}`, '▶️');
                }
            });
        });

        // 1-Click Delete button on playlist card
        document.querySelectorAll('[data-delete-pl]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const plId = btn.getAttribute('data-delete-pl');
                const pl = Importer.getPlaylistById(plId);
                const title = pl ? pl.name : 'this playlist';
                if (confirm(`Delete "${title}"?`)) {
                    Importer.deletePlaylist(plId);
                    showToast('Playlist deleted', '🗑️');
                    renderLibraryView();
                }
            });
        });
    }

    // 3G-2. Playlist Detail View (Lists all songs so user can browse and play)
    async function renderPlaylistDetailView(playlistId) {
        let playlist = Importer.getPlaylistById(playlistId);
        if (!playlist && (playlistId === 'playlist_latest_tamil' || playlistId === 'latest songs')) {
            playlist = window.LATEST_TAMIL_PLAYLIST;
        }
        if (!playlist) {
            await renderLibraryView();
            return;
        }

        const tracks = playlist.tracks || [];
        setActiveViewSongs(tracks);
        const safePlaylistArt = escapeHtml(sanitizeUrl(playlist.artwork, 'assets/foryou_latest_tamil.jpg'));
        const safePlaylistName = escapeHtml(decodeHtmlEntities(playlist.name || 'Playlist'));
        const safePlaylistDesc = escapeHtml(decodeHtmlEntities(playlist.description || 'Custom collection on Omonk'));
        const safePlaylistSub = escapeHtml(decodeHtmlEntities(playlist.subtitle || `• ${tracks.length} songs`));
        const isOwnedPlaylist = Boolean(Importer.getPlaylistById(playlist.id));
        const failedCount = Number(playlist._importReport?.skippedCount || playlist._importReport?.failedTracks?.length || 0);
        const canSplitJukebox = isOwnedPlaylist && tracks.length === 1 && (/jukebox|hour|full\s*album|mashup|medley|non.?stop|hits|collection|melod|evergreen|best\s*of/i.test(playlist.name || '') || (tracks[0]?.duration > 480));

        let html = `
            <button class="btn-chip" id="backToPlaylistsBtn" style="margin-bottom: 14px; width: fit-content;">← Back to Playlists</button>

                        <!-- Modern Playlist Hero Banner (Matching User Reference) -->
            <div class="hero-banner playlist-hero" style="background: linear-gradient(135deg, rgba(29, 185, 84, 0.2) 0%, rgba(15, 23, 42, 0.85) 100%), var(--bg-surface); padding: 32px 36px; border-radius: 16px;">
                <img class="playlist-hero-art" src="${safePlaylistArt}" alt="${safePlaylistName}" data-fallback-src="assets/foryou_latest_tamil.jpg" style="width: 190px; height: 190px; min-width: 190px; border-radius: 8px; box-shadow: 0 12px 36px rgba(0,0,0,0.6); object-fit: cover;">
                <div class="hero-info" style="display: flex; flex-direction: column; justify-content: flex-end; gap: 8px;">
                    <span class="hero-tag" style="background: transparent; color: #fff; font-size: 12px; font-weight: 800; letter-spacing: 1px; padding: 0; text-transform: uppercase;">PUBLIC PLAYLIST</span>
                    <h1 class="hero-title" style="font-size: clamp(28px, 4vw, 52px); font-weight: 900; line-height: 1.1; margin: 0; letter-spacing: -0.5px;">${safePlaylistName}</h1>
                    <p class="hero-desc" style="color: rgba(255,255,255,0.7); font-size: 14px; margin: 4px 0 2px;">${safePlaylistDesc}</p>
                    <p class="hero-submeta" style="color: rgba(255,255,255,0.5); font-size: 13px; margin: 0; font-weight: 500;">${safePlaylistSub}</p>
                </div>
            </div>

            <!-- Modern Playlist Action Row (Play, Shuffle, Add, Modern Download, More, List) -->
            <div class="playlist-action-bar">
                <button class="btn-play-circle" id="playAllPlaylistBtn" title="Play All">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                </button>
                <button class="action-circle-btn" id="shufflePlaylistBtn" title="Shuffle">
                    🔀
                </button>
                <button class="action-circle-btn" id="savePlaylistBtn" title="Add to Library">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
                </button>
                <!-- Modern Circular Download Option -->
                <button class="modern-download-btn action-circle-btn" id="playlistDownloadAllBtn" title="Download for Offline Playback">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <polyline points="8 12 12 16 16 12"></polyline>
                        <line x1="12" y1="8" x2="12" y2="16"></line>
                    </svg>
                </button>
                ${tracks.length > 0 && isOwnedPlaylist ? `<button class="btn-chip" id="repairPlaylistArtBtn" title="Refresh individual track artwork without changing order or likes" style="padding: 6px 12px; font-size: 12px; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.18); color: #fff;">🖼️ Refresh Art</button>` : ''}
                ${canSplitJukebox ? `<button class="btn-chip" id="splitJukeboxBtn" title="Split Jukebox into individual songs" style="padding: 6px 12px; font-size: 12px; background: rgba(232,197,123,0.14); border: 1px solid rgba(232,197,123,0.35); color: #f6dda4;">✂️ Split into Individual Songs</button>` : ''}
                ${isOwnedPlaylist ? `<button class="btn-chip" id="renamePlaylistBtn" title="Rename playlist" style="padding: 6px 12px; font-size: 12px;">✏️ Rename</button>` : ''}
                ${isOwnedPlaylist ? `<button class="btn-chip" id="deletePlaylistBtn" title="Delete playlist" style="padding: 6px 12px; font-size: 12px; background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.32); color: #fca5a5;">🗑️ Delete</button>` : ''}
                <button class="action-circle-btn" id="morePlaylistBtn" title="Add Playlist to Queue">
                    •••
                </button>
                <div style="margin-left: auto; display: flex; align-items: center; gap: 8px; color: rgba(255,255,255,0.6); font-size: 13px; font-weight: 600; cursor: pointer;">
                    <span>List</span>
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M4 6h16v2H4zm0 5h16v2H4zm0 5h16v2H4z"/></svg>
                </div>
            </div>

            ${failedCount > 0 ? `
            <div class="import-partial-banner" style="margin-top: 16px; padding: 12px 16px; border-radius: 12px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
                <span style="font-size: 13px; color: #fde68a;">⚠️ ${failedCount} track${failedCount === 1 ? '' : 's'} could not be resolved during import.</span>
                ${typeof Importer.retryFailedTracks === 'function' && Array.isArray(playlist._importReport?.failedTracks) && playlist._importReport.failedTracks.length > 0 ? `<button type="button" class="btn-chip primary" id="retryFailedImportBtn" style="padding: 6px 14px; font-size: 12px;">🔄 Retry Failed Tracks</button>` : ''}
            </div>
            ` : ''}

            <!-- Playlist Tracklist -->
            <section style="margin-top: 24px;">
                <div class="section-header" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 16px;">
                    <div class="section-title-wrap">
                        <h2 class="section-title" style="margin: 0;">Playlist Songs (${tracks.length})</h2>
                        <span class="section-subtitle">Click any track to stream</span>
                    </div>
                    <div class="section-header-actions" style="display: flex; gap: 8px;">
                        <button class="btn-chip primary" id="playlistSectionPlayAllBtn" style="padding: 7px 18px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; border-radius: 20px; cursor: pointer;">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                            Play All
                        </button>
                        <button class="btn-chip" id="playlistSectionShuffleBtn" style="padding: 7px 14px; font-weight: 600; background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); border-radius: 20px; cursor: pointer;">
                            🔀 Shuffle
                        </button>
                    </div>
                </div>
                <div class="track-table">
                    ${renderTrackRowsHtml(tracks)}
                </div>
            </section>
        `;

        contentScroll.innerHTML = html;

        const startPlaylistPlayAll = () => {
            if (tracks.length > 0) {
                _canonicalHomePinned = false;
                AudioPlayer.isShuffled = false;
                AudioPlayer.isSequentialContext = true;
                AudioPlayer.currentContext = 'playlist';
                const shuffleBtn = document.getElementById('shuffleBtn');
                if (shuffleBtn) shuffleBtn.classList.remove('active');
                AudioPlayer.playTrack(tracks[0], tracks, 0, true);
                showToast(`Playing ${decodeHtmlEntities(playlist.name)}`, '▶️');
            }
        };

        const startPlaylistShuffle = () => {
            if (tracks.length > 0) {
                _canonicalHomePinned = false;
                AudioPlayer.isShuffled = true;
                AudioPlayer.isSequentialContext = true;
                AudioPlayer.currentContext = 'playlist';
                const shuffleBtn = document.getElementById('shuffleBtn');
                if (shuffleBtn) shuffleBtn.classList.add('active');
                const shuffled = shuffleArray(tracks);
                AudioPlayer.playTrack(shuffled[0], shuffled, 0, true);
                showToast(`Shuffling ${decodeHtmlEntities(playlist.name)}`, '🔀');
            }
        };

        document.getElementById('backToPlaylistsBtn')?.addEventListener('click', () => renderView('library'));
        document.getElementById('playAllPlaylistBtn')?.addEventListener('click', startPlaylistPlayAll);

        const plDlBtn = document.getElementById('playlistDownloadAllBtn');
        if (plDlBtn) {
            plDlBtn.addEventListener('click', async () => {
                if (tracks.length === 0) return;
                plDlBtn.classList.add('downloading');
                showToast(`Downloading "${playlist.name}" (${tracks.length} songs) offline...`, '⬇️');
                let count = 0;
                for (const t of tracks) {
                    try {
                        const engine = window.OfflineEngine || window.OfflineManager;
                        if (engine) {
                            await engine.downloadTrackToOfflineDB(t);
                            count++;
                        }
                    } catch (err) {
                        console.warn('Offline download error:', err);
                    }
                }
                plDlBtn.classList.remove('downloading');
                plDlBtn.classList.add('downloaded');
                plDlBtn.innerHTML = `
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="var(--color-primary, #00d2ff)">
                        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                    </svg>
                `;
                showToast(`Saved "${playlist.name}" offline for seamless playback!`, '✅');
                updateOfflineUI();
            });
        }
        document.getElementById('playlistSectionPlayAllBtn')?.addEventListener('click', startPlaylistPlayAll);
        document.getElementById('shufflePlaylistBtn')?.addEventListener('click', startPlaylistShuffle);
        document.getElementById('playlistSectionShuffleBtn')?.addEventListener('click', startPlaylistShuffle);

        const retryFailedBtn = document.getElementById('retryFailedImportBtn');
        if (retryFailedBtn && typeof Importer.retryFailedTracks === 'function') {
            retryFailedBtn.addEventListener('click', async () => {
                retryFailedBtn.disabled = true;
                retryFailedBtn.textContent = '⏳ Retrying...';
                try {
                    const res = await Importer.retryFailedTracks(playlist.id);
                    if (res.recoveredCount > 0) {
                        showToast(`Recovered ${res.recoveredCount} track${res.recoveredCount === 1 ? '' : 's'}!`, '🎉');
                    } else {
                        showToast('No additional unavailable tracks could be resolved right now.', 'ℹ️');
                    }
                    renderPlaylistDetailView(playlist.id);
                } catch (err) {
                    showToast(`Retry failed: ${err?.message || 'Try again later'}`, '⚠️');
                    retryFailedBtn.disabled = false;
                    retryFailedBtn.textContent = '🔄 Retry Failed Tracks';
                }
            });
        }

        const repairArtBtn = document.getElementById('repairPlaylistArtBtn');
        if (repairArtBtn && typeof Importer.repairPlaylistArtwork === 'function') {
            repairArtBtn.addEventListener('click', async () => {
                repairArtBtn.disabled = true;
                repairArtBtn.textContent = '⏳ Refreshing...';
                try {
                    const res = await Importer.repairPlaylistArtwork(playlist.id, { force: false });
                    if (res.updated > 0) {
                        showToast(`Updated individual artwork for ${res.updated} tracks!`, '🖼️');
                        renderPlaylistDetailView(playlist.id);
                    } else {
                        showToast('All tracks already use best available individual artwork.', '✅');
                        repairArtBtn.disabled = false;
                        repairArtBtn.textContent = '🖼️ Refresh Art';
                    }
                } catch (err) {
                    showToast('Artwork refresh failed: ' + (err.message || 'Retry later'), '⚠️');
                    repairArtBtn.disabled = false;
                    repairArtBtn.textContent = '🖼️ Refresh Art';
                }
            });
        }

        // Automatically repair existing Spotify & YouTube imported playlists if multiple tracks share the playlist cover or use low-res YouTube/fallback thumbnails
        const isPlImportedForArt = String(playlist.id || '').startsWith('pl_sp_') || String(playlist.id || '').startsWith('pl_yt_');
        if (
            isPlImportedForArt &&
            tracks.length > 0 &&
            !playlist._autoArtworkRepaired &&
            typeof Importer.repairPlaylistArtwork === 'function'
        ) {
            const weakArtCount = tracks.filter(t => {
                const a = String(t?.artwork || t?.image || '').trim().toLowerCase();
                const s = String(t?.artworkSource || '').trim().toLowerCase();
                const isWeak = !a || a.includes('ytimg.com') || a.includes('img.youtube.com') || a.includes('yt3.ggpht.com') || a.includes('/playlist') || s === 'youtube_thumb' || s === 'playlist_cover' || s === 'playlist_fallback' || s === 'fallback';
                const isShared = Boolean(tracks.length > 1 && playlist.artwork && (t?.artwork || t?.image || '') === playlist.artwork);
                return isWeak || isShared;
            }).length;
            if (weakArtCount > 0) {
                playlist._autoArtworkRepaired = true;
                Importer.repairPlaylistArtwork(playlist.id, { force: false }).then(res => {
                    if (res.updated > 0 && currentView === 'playlist-detail') {
                        renderPlaylistDetailView(playlist.id);
                    }
                }).catch(() => {});
            }
        }

        const savePlBtn = document.getElementById('savePlaylistBtn');
        if (savePlBtn) {
            savePlBtn.addEventListener('click', () => {
                if (typeof Importer !== 'undefined' && Importer.playlists) {
                    const exists = Importer.playlists.some(p => p.id === playlist.id);
                    if (!exists) {
                        Importer.playlists.unshift(playlist);
                    }
                    Importer.savePlaylists();
                    savePlBtn.classList.add('active');
                    savePlBtn.style.color = '#00d2ff';
                    showToast(`Saved "${playlist.name}" to Your Library!`, '✅');
                }
            });
        }

        const morePlBtn = document.getElementById('morePlaylistBtn');
        if (morePlBtn) {
            morePlBtn.addEventListener('click', () => {
                tracks.forEach(t => AudioPlayer.addToQueue(t));
                showToast(`Added ${tracks.length} tracks from "${playlist.name}" to Queue`, '➕');
            });
        }

        document.getElementById('renamePlaylistBtn')?.addEventListener('click', () => {
            if (typeof Importer.renamePlaylist !== 'function') return;
            const nextName = prompt('Rename playlist:', playlist.name || '');
            if (nextName === null) return;
            const clean = nextName.trim();
            if (!clean) {
                showToast('Playlist name cannot be empty', '⚠️');
                return;
            }
            const res = Importer.renamePlaylist(playlist.id, clean);
            if (res && res.success) {
                showToast(`Renamed to "${clean}"`, '✏️');
                renderPlaylistDetailView(playlist.id);
            } else {
                showToast(res?.reason || 'Could not rename playlist', '⚠️');
            }
        });

        if (isOwnedPlaylist && tracks.length > 0) {
            contentScroll.querySelectorAll('.track-row').forEach((row) => {
                const idx = parseInt(row.getAttribute('data-index'), 10);
                const actions = row.querySelector('.track-actions');
                if (!actions || !Number.isInteger(idx) || idx < 0 || idx >= tracks.length) return;
                const trk = tracks[idx];
                const wrap = document.createElement('span');
                wrap.className = 'playlist-row-manage';
                const upBtn = document.createElement('button');
                upBtn.type = 'button';
                upBtn.className = 'action-icon-btn playlist-manage-btn';
                upBtn.title = 'Move up';
                upBtn.setAttribute('aria-label', 'Move track up');
                upBtn.textContent = '↑';
                upBtn.disabled = idx === 0;
                upBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (typeof Importer.moveTrackInPlaylist === 'function') {
                        Importer.moveTrackInPlaylist(playlist.id, idx, idx - 1);
                        renderPlaylistDetailView(playlist.id);
                    }
                });
                const downBtn = document.createElement('button');
                downBtn.type = 'button';
                downBtn.className = 'action-icon-btn playlist-manage-btn';
                downBtn.title = 'Move down';
                downBtn.setAttribute('aria-label', 'Move track down');
                downBtn.textContent = '↓';
                downBtn.disabled = idx === tracks.length - 1;
                downBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (typeof Importer.moveTrackInPlaylist === 'function') {
                        Importer.moveTrackInPlaylist(playlist.id, idx, idx + 1);
                        renderPlaylistDetailView(playlist.id);
                    }
                });
                const rmBtn = document.createElement('button');
                rmBtn.type = 'button';
                rmBtn.className = 'action-icon-btn playlist-manage-btn playlist-remove-btn';
                rmBtn.title = 'Remove from playlist';
                rmBtn.setAttribute('aria-label', 'Remove track from playlist');
                rmBtn.textContent = '✕';
                rmBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (typeof Importer.removeTrackFromPlaylist === 'function') {
                        Importer.removeTrackFromPlaylist(playlist.id, trk.id);
                        showToast(`Removed "${decodeHtmlEntities(trk.title || 'Track')}"`, '🗑️');
                        renderPlaylistDetailView(playlist.id);
                    }
                });
                wrap.append(upBtn, downBtn, rmBtn);
                actions.appendChild(wrap);
            });
        }

        document.getElementById('deletePlaylistBtn')?.addEventListener('click', () => {
            if (confirm(`Delete playlist "${playlist.name}"?`)) {
                Importer.deletePlaylist(playlist.id);
                showToast('Playlist deleted', '🗑️');
                renderView('library');
            }
        });

        const splitBtn = document.getElementById('splitJukeboxBtn');
        if (splitBtn) {
            splitBtn.addEventListener('click', async () => {
                try {
                    splitBtn.textContent = '⏳ Splitting Tracks...';
                    splitBtn.disabled = true;
                    showToast('Splitting YouTube Jukebox into individual songs...', '✂️');
                    await Importer.splitJukeboxPlaylist(playlist.id);
                    showToast(`Split into ${playlist.tracks.length} songs!`, '🎉');
                    renderPlaylistDetailView(playlist.id);
                } catch (err) {
                    splitBtn.textContent = '✂️ Split into Individual Songs';
                    splitBtn.disabled = false;
                    showToast(err.message, '⚠️');
                }
            });
        }

        // Auto-split single jukebox track if detected on view open
        if (tracks.length === 1 && (/jukebox|hour|full\s*album|mashup|medley|non.?stop|hits|collection|melod|evergreen|best\s*of/i.test(playlist.name) || (tracks[0]?.duration > 480)) && !playlist._autoSplitAttempted) {
            playlist._autoSplitAttempted = true;
            Importer.splitJukeboxPlaylist(playlist.id).then(updated => {
                if (updated && updated.tracks.length > 1) {
                    showToast(`Auto-split into ${updated.tracks.length} songs!`, '🎉');
                    renderPlaylistDetailView(playlist.id);
                }
            }).catch(() => {});
        }

        bindTrackRowEvents(tracks);
    }

    // 3G-3. Podcasts View (Spotify & Global Top Shows)
    window.PodcastCatalogCache = window.PodcastCatalogCache || {};

    function formatPodcastDuration(sec) {
        if (!sec || isNaN(sec)) return '30 min';
        if (sec >= 3600) {
            const h = Math.floor(sec / 3600);
            const m = Math.floor((sec % 3600) / 60);
            return `${h} hr ${m > 0 ? `${m} min` : ''}`.trim();
        }
        const m = Math.floor(sec / 60);
        return `${m} min`;
    }

    async function renderPodcastsView() {
        let podcasts = [];
        try {
            const res = await fetch(`${API_PREFIX}/api/podcasts`);
            const data = await res.json();
            podcasts = data.podcasts || [];
            podcasts.forEach(p => {
                window.PodcastCatalogCache[p.id] = p;
            });
        } catch (e) {
            console.error('Podcasts fetch error:', e);
        }

        let html = `
            <div class="section-header">
                <div class="section-title-wrap">
                    <h1 class="section-title">🎙️ Podcasts & Original Audio Shows</h1>
                    <span class="section-subtitle">Stream full talk shows, deep-dive interviews, and comedy</span>
                </div>
                <div class="search-box" style="max-width: 300px;">
                    <span class="search-icon">🔍</span>
                    <input type="text" class="search-input" id="podcastSearchInput" placeholder="Search podcasts & shows...">
                </div>
            </div>

            <div class="podcast-grid" id="podcastsGrid">
                ${renderPodcastCardsHtml(podcasts)}
            </div>
        `;

        contentScroll.innerHTML = html;
        bindPodcastGridClicks();

        // Real-time Debounced Search
        const searchInput = document.getElementById('podcastSearchInput');
        let podSearchDebounce = null;
        let podSearchAbortCtrl = null;
        let podSearchToken = 0;

        const performPodcastSearch = async (q) => {
            const thisToken = ++podSearchToken;
            if (podSearchAbortCtrl) {
                try { podSearchAbortCtrl.abort(); } catch (e) {}
            }
            podSearchAbortCtrl = new AbortController();
            const signal = podSearchAbortCtrl.signal;

            const endpoint = q
                ? `${API_PREFIX}/api/podcasts?q=${encodeURIComponent(q)}`
                : `${API_PREFIX}/api/podcasts`;

            try {
                const res = await fetch(endpoint, { signal });
                if (thisToken !== podSearchToken || !res.ok) return;
                const data = await res.json();
                if (thisToken !== podSearchToken) return;
                const grid = document.getElementById('podcastsGrid');
                if (grid && Array.isArray(data.podcasts)) {
                    data.podcasts.forEach(p => { window.PodcastCatalogCache[p.id] = p; });
                    grid.innerHTML = renderPodcastCardsHtml(data.podcasts);
                    bindPodcastGridClicks();
                }
            } catch (err) {
                if (err?.name !== 'AbortError') {
                    console.warn('Podcast search err:', err);
                }
            }
        };

        searchInput?.addEventListener('input', () => {
            clearTimeout(podSearchDebounce);
            podSearchDebounce = setTimeout(() => {
                performPodcastSearch(searchInput.value.trim());
            }, 250);
        });

        searchInput?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                clearTimeout(podSearchDebounce);
                performPodcastSearch(searchInput.value.trim());
            }
        });
    }

    function renderPodcastCardsHtml(podcastList) {
        if (!podcastList || podcastList.length === 0) {
            return '<div style="color: var(--text-muted); padding: 40px; grid-column: 1 / -1; text-align: center;">No podcasts found. Try another search term.</div>';
        }
        return podcastList.map(p => {
            const cleanName = escapeHtml(decodeHtmlEntities(p.name || 'Podcast'));
            const cleanPublisher = escapeHtml(decodeHtmlEntities(p.publisher || 'Studio Host'));
            const cleanDesc = escapeHtml(decodeHtmlEntities(p.description || ''));
            const cleanBadge = escapeHtml(decodeHtmlEntities(p.badge || 'Podcast'));
            const safeAvatar = escapeHtml(sanitizeUrl(p.avatar, 'https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=500'));
            return `
            <div class="podcast-card" data-podcast-id="${escapeHtml(String(p.id || ''))}">
                <div class="podcast-cover-wrap">
                    <img class="podcast-cover-img" src="${safeAvatar}" alt="${cleanName}" loading="lazy" data-fallback-src="https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=500">
                    <span class="podcast-badge-tag">${cleanBadge}</span>
                </div>
                <div class="podcast-title">${cleanName}</div>
                <div class="podcast-publisher">${cleanPublisher}</div>
                <div class="podcast-desc">${cleanDesc}</div>
            </div>
        `;
        }).join('');
    }

    function bindPodcastGridClicks() {
        document.querySelectorAll('.podcast-card').forEach(card => {
            card.addEventListener('click', () => {
                const pid = card.getAttribute('data-podcast-id');
                renderView('podcast-detail', pid);
            });
        });
    }

    // 3G-4. Spotify-Grade Podcast Detail & Episodes View
    window.PodcastEpisodesCache = window.PodcastEpisodesCache || {};

    async function renderPodcastDetailView(podcastId) {
        let showInfo = window.PodcastCatalogCache?.[podcastId] || null;
        let cachedEpisodes = window.PodcastEpisodesCache[podcastId] || null;

        // If no cached info or episodes, show skeleton loader
        if (!showInfo || !cachedEpisodes) {
            contentScroll.innerHTML = '<div style="text-align: center; padding: 60px;"><div class="pulse-loader"></div><p style="color: var(--text-muted); margin-top: 14px;">Loading podcast details & episodes...</p></div>';
        }

        let episodes = cachedEpisodes || [];

        try {
            const feedParam = showInfo?.feedUrl ? `&feed=${encodeURIComponent(showInfo.feedUrl)}` : '';
            const epRes = await fetch(`${API_PREFIX}/api/podcast/episodes?id=${encodeURIComponent(podcastId)}${feedParam}`);
            const epData = await epRes.json();

            if (epData.podcast) {
                showInfo = Object.assign(showInfo || {}, epData.podcast);
                window.PodcastCatalogCache[podcastId] = showInfo;
                if (showInfo.id && showInfo.id !== podcastId) {
                    window.PodcastCatalogCache[showInfo.id] = showInfo;
                }
            }
            if (epData.episodes && epData.episodes.length > 0) {
                episodes = epData.episodes;
                window.PodcastEpisodesCache[podcastId] = episodes;
                if (showInfo?.id && showInfo.id !== podcastId) {
                    window.PodcastEpisodesCache[showInfo.id] = episodes;
                }
            }
        } catch (e) {
            console.error('Failed to load episodes:', e);
        }

        if (!showInfo) {
            showInfo = {
                name: "Podcast Show",
                publisher: "Studio Audio",
                avatar: "https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=500",
                description: "Full audio episodes with high quality streaming.",
                badge: "Podcast",
                rating: "4.9 ★",
                genres: ["Talk Show", "Interviews"]
            };
        }

        // Follow status from localStorage
        const followedShows = JSON.parse(localStorage.getItem('followed_podcasts') || '[]');
        let isFollowed = followedShows.includes(showInfo.id) || followedShows.includes(showInfo.name);

        const currentPlayingTrack = AudioPlayer.getCurrentTrack();
        const playingEpId = currentPlayingTrack?.isPodcast ? currentPlayingTrack.id : null;

        const cleanShowName = decodeHtmlEntities(showInfo.name || 'Podcast Show');
        const cleanPublisher = decodeHtmlEntities(showInfo.publisher || 'Studio Audio');
        const cleanAbout = escapeHtml(decodeHtmlEntities(showInfo.description || 'Streaming official podcast audio.'))
            .replace(/\n/g, '<br>');

        const normalizedEpisodes = (episodes || []).map(ep => {
            const epArt = ep.artwork || ep.image || showInfo.avatar || 'https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=500';
            return {
                ...ep,
                title: decodeHtmlEntities(ep.title || 'Podcast Episode'),
                artist: decodeHtmlEntities(ep.artist || cleanPublisher || cleanShowName),
                author: decodeHtmlEntities(ep.author || cleanPublisher || cleanShowName),
                album: decodeHtmlEntities(ep.album || cleanShowName),
                podcastTitle: cleanShowName,
                description: decodeHtmlEntities(ep.description || ''),
                artwork: epArt,
                image: epArt,
                isPodcast: true,
                type: 'podcast',
                quality: ep.quality || 'Podcast Audio Stream'
            };
        });
        episodes = normalizedEpisodes;

        const genresList = (showInfo.genres && showInfo.genres.length > 0)
            ? showInfo.genres.map(g => decodeHtmlEntities(String(g)))
            : [decodeHtmlEntities(showInfo.category || 'Podcast'), 'Talk Show'];

        const safeShowAvatar = escapeHtml(sanitizeUrl(showInfo.avatar, 'https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=500'));
        const safeSpotifyUrl = showInfo.spotifyUrl ? sanitizeUrl(showInfo.spotifyUrl, '') : '';

        let html = `
            <!-- Spotify-Style Header Banner (Screenshot 4) -->
            <div class="podcast-spotify-header">
                <div class="podcast-header-content">
                    <img class="podcast-header-art" src="${safeShowAvatar}" alt="${escapeHtml(cleanShowName)}" data-fallback-src="https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=500">
                    <div class="podcast-header-details">
                        <span class="podcast-header-pill">Podcast</span>
                        <h1 class="podcast-header-title">${escapeHtml(cleanShowName)}</h1>
                        <div class="podcast-header-host">${escapeHtml(cleanPublisher)}</div>
                        <div class="podcast-header-actions">
                            <button class="podcast-follow-btn ${isFollowed ? 'following' : ''}" id="podcastFollowBtn">
                                ${isFollowed ? 'Following ✓' : 'Follow'}
                            </button>
                            <button class="podcast-more-btn" id="podcastMoreBtn" title="More options">•••</button>
                            ${safeSpotifyUrl ? `
                                <a href="${escapeHtml(safeSpotifyUrl)}" target="_blank" rel="noopener noreferrer" class="podcast-spotify-link-btn" style="text-decoration:none; display:inline-flex; align-items:center; gap:6px; padding: 10px 18px; border-radius: 9999px; background: rgba(30, 215, 96, 0.15); color: #1ed760; border: 1px solid rgba(30, 215, 96, 0.4); font-size: 13px; font-weight: 700; cursor:pointer;">
                                    <span>🎧 Open Episode Stream</span>
                                </a>
                            ` : ''}
                            ${episodes.length > 0 ? `
                                <button class="podcast-play-all-btn" id="playLatestEpisodeBtn">
                                    ▶ Play Latest Episode
                                </button>
                            ` : ''}
                        </div>
                    </div>
                </div>
            </div>

            <!-- Spotify-Style Clean About Section (Screenshot 4) -->
            <div class="podcast-about-section">
                <h2 class="podcast-section-heading">About</h2>
                <p class="podcast-about-text">${cleanAbout}</p>
                <div class="podcast-tags-row">
                    <span class="podcast-rating-pill">${escapeHtml(showInfo.rating || '4.9 ★ (7.3k)')}</span>
                    <span class="podcast-dot">•</span>
                    ${genresList.map((g, i) => `
                        <span class="podcast-genre-pill">${escapeHtml(g)}</span>
                        ${i < genresList.length - 1 ? '<span class="podcast-dot">•</span>' : ''}
                    `).join('')}
                </div>
            </div>

            <!-- Spotify-Style All Episodes Section (Screenshot 4) -->
            <section class="podcast-episodes-section">
                <div class="section-header" style="margin-bottom: 18px;">
                    <div class="section-title-wrap">
                        <h2 class="podcast-section-heading">All Episodes (${episodes.length})</h2>
                        <span class="section-subtitle">Official podcast audio streams</span>
                    </div>
                </div>

                <div class="episode-list">
                    ${episodes.length === 0 ? '<div style="color: var(--text-muted); text-align: center; padding: 40px; background: rgba(255,255,255,0.02); border-radius: 12px; border: 1px dashed var(--border-glass);">No episodes available currently.</div>' : ''}
                    ${episodes.map((ep, idx) => {
                        const isThisPlaying = playingEpId === ep.id;
                        const epThumb = escapeHtml(sanitizeUrl(ep.artwork || showInfo.avatar, 'https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=500'));
                        const cleanEpTitle = escapeHtml(ep.title);
                        const cleanEpDesc = escapeHtml(ep.description || 'Full audio episode.');
                        return `
                            <div class="episode-row ${isThisPlaying ? 'is-playing-episode' : ''}" data-episode-id="${escapeHtml(String(ep.id || ''))}" data-idx="${idx}">
                                <img class="episode-thumb" src="${epThumb}" alt="${cleanEpTitle}" loading="lazy" data-fallback-src="${safeShowAvatar}">
                                <div class="episode-info">
                                    <div class="episode-title ${isThisPlaying ? 'playing' : ''}">${cleanEpTitle}</div>
                                    <div class="episode-snippet">${cleanEpDesc}</div>
                                    <div class="episode-meta">
                                        <span>📅 ${escapeHtml(ep.pubDate || 'Recent')}</span>
                                        <span class="podcast-dot">•</span>
                                        <span>⏱️ ${formatPodcastDuration(ep.duration)}</span>
                                        <span class="podcast-dot">•</span>
                                        <span style="color: #00d2ff; font-weight: 600;">🎧 Studio Audio</span>
                                    </div>
                                </div>
                                <div class="episode-actions">
                                    <button class="episode-play-btn" data-play-ep="${idx}" title="Play episode">
                                        ${isThisPlaying ? '⏸' : '▶'}
                                    </button>
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </section>
        `;

        contentScroll.innerHTML = html;

        // Follow Toggle Button
        const followBtn = document.getElementById('podcastFollowBtn');
        followBtn?.addEventListener('click', () => {
            let list = JSON.parse(localStorage.getItem('followed_podcasts') || '[]');
            const key = showInfo.id || cleanShowName;
            if (list.includes(key)) {
                list = list.filter(k => k !== key && k !== showInfo.id && k !== cleanShowName);
                followBtn.classList.remove('following');
                followBtn.textContent = 'Follow';
                showToast(`Unfollowed ${cleanShowName}`, '🎙️');
            } else {
                list.push(key);
                followBtn.classList.add('following');
                followBtn.textContent = 'Following ✓';
                showToast(`Following ${cleanShowName}`, '❤️');
            }
            localStorage.setItem('followed_podcasts', JSON.stringify(list));
        });

        const playPodcastEpisode = (epIdx) => {
            const ep = episodes[epIdx];
            if (!ep) return;
            _canonicalHomePinned = false;
            AudioPlayer.isShuffled = false;
            AudioPlayer.isSequentialContext = true;
            AudioPlayer.currentContext = 'podcast';
            window.currentPlaylistContextName = cleanShowName;
            AudioPlayer.playTrack(ep, episodes, epIdx, true);
            showToast(`Playing: ${ep.title}`, '🎙️');
        };

        // Play Latest Episode
        document.getElementById('playLatestEpisodeBtn')?.addEventListener('click', () => {
            if (episodes.length > 0) {
                playPodcastEpisode(0);
            }
        });

        // Episode Row / Button Clicks
        document.querySelectorAll('[data-play-ep]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.getAttribute('data-play-ep'), 10);
                playPodcastEpisode(idx);
            });
        });

        document.querySelectorAll('.episode-row').forEach(row => {
            row.addEventListener('click', () => {
                const idx = parseInt(row.getAttribute('data-idx'), 10);
                playPodcastEpisode(idx);
            });
        });
    }

    // 3H-0. Recently Played View
    async function renderRecentView() {
        const merged = [];
        const seenIds = new Set();
        const pushUnique = (t) => {
            if (!t || (!t.id && !t.title)) return;
            const k = String(t.id || t.title);
            if (seenIds.has(k)) return;
            seenIds.add(k);
            merged.push(t);
        };

        if (AudioPlayer && Array.isArray(AudioPlayer.history)) {
            [...AudioPlayer.history].reverse().forEach(pushUnique);
        }
        const playbackKey = (window.ProfileManager && window.ProfileManager.getStorageKey)
            ? window.ProfileManager.getStorageKey('playback_state')
            : 'lossless_prof_local_primary_playback_state';
        try {
            const rawState = localStorage.getItem(playbackKey);
            if (rawState) {
                const st = JSON.parse(rawState);
                if (st?.track) pushUnique(st.track);
                if (Array.isArray(st?.history)) [...st.history].reverse().forEach(pushUnique);
            }
        } catch (e) {}

        if (window.SpotifyEngine && typeof window.SpotifyEngine.getProfile === 'function') {
            const spHist = window.SpotifyEngine.getProfile()?.history || [];
            for (const h of spHist) {
                const found = findTrackById(h.id) || (window.AllSongPool || []).find(s => String(s.id) === String(h.id));
                if (found) pushUnique(found);
                else if (h.title) {
                    pushUnique({
                        id: String(h.id || ('rec_' + Math.random().toString(36).slice(2, 8))),
                        title: h.title,
                        artist: h.artist || 'Featured Artist',
                        album: h.album || 'Recently Played',
                        duration: h.duration || 210,
                        artwork: h.artwork || '',
                        quality: '320 kbps AAC'
                    });
                }
            }
        }

        setActiveViewSongs(merged);

        const html = `
            <div class="section-header">
                <div class="section-title-wrap">
                    <h1 class="section-title">🕒 Recently Played</h1>
                    <span class="section-subtitle">${merged.length} tracks in your session history</span>
                </div>
            </div>
            ${merged.length === 0 ? `
                <div style="text-align: center; padding: 60px; color: var(--text-muted);">
                    <div style="font-size: 40px; margin-bottom: 10px;">🕒</div>
                    <p>No recently played songs yet. Start listening to build your history!</p>
                </div>
            ` : `
                <div class="track-table">
                    ${renderTrackRowsHtml(merged)}
                </div>
            `}
        `;
        contentScroll.innerHTML = html;
        bindTrackRowEvents(merged);
    }

    // 3H. Liked Songs View
    async function renderLikedView() {
        const likedTracks = Array.from(likedTracksMap.values()).reverse();
        // Fallback for any legacy IDs present in allLoadedSongs
        for (const id of likedTrackIds) {
            if (!likedTracksMap.has(id)) {
                const found = allLoadedSongs.find(t => String(t.id) === String(id));
                if (found) {
                    likedTracksMap.set(id, found);
                    likedTracks.unshift(found);
                }
            }
        }

        let html = `
            <div class="section-header">
                <div class="section-title-wrap">
                    <h1 class="section-title">❤️ Liked Songs</h1>
                    <span class="section-subtitle">${likedTracks.length} favorite tracks</span>
                </div>
            </div>
            ${likedTracks.length === 0 ? `
                <div style="text-align: center; padding: 60px; color: var(--text-muted);">
                    <div style="font-size: 40px; margin-bottom: 10px;">🤍</div>
                    <p>No liked songs yet. Click the heart button while listening!</p>
                </div>
            ` : `
                <div class="track-table">
                    ${renderTrackRowsHtml(likedTracks)}
                </div>
            `}
        `;
        contentScroll.innerHTML = html;
        bindTrackRowEvents(likedTracks);
    }

    
    // Compatibility alias: renderTrackRows delegates to renderTrackRowsHtml
    function renderTrackRows(tracks, likedSet, offlineSet) {
        return renderTrackRowsHtml(tracks);
    }

    // ProfileManager stores blocked IDs in localStorage as an array.
    // Normalize both array and Set callers before track-row rendering.
    function normalizeBlockedTrackIds(value) {
        const ids = Array.isArray(value)
            ? value
            : (value instanceof Set ? Array.from(value) : []);
        return new Set(ids
            .filter(id => id !== null && id !== undefined)
            .map(id => String(id).trim())
            .filter(Boolean));
    }

    // Helper: HTML Generator for Track Rows
    function renderTrackRowsHtml(tracks, isOfflineView = false) {
        currentViewRenderedTracks = Array.isArray(tracks) ? tracks : [];
        if (!tracks || tracks.length === 0) {
            updateBulkPlaylistBar();
            return '<div style="text-align: center; padding: 20px; color: var(--text-muted);">No tracks found</div>';
        }

        const currentTrack = AudioPlayer.getCurrentTrack();
        const fallbackArt = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 50 50'%3E%3Crect width='50' height='50' rx='6' fill='%231e1e28'/%3E%3Ctext x='50%25' y='55%25' dominant-baseline='middle' text-anchor='middle' font-size='22' fill='%2371717a'%3E🎵%3C/text%3E%3C/svg%3E";

        const isAudioPlaying = !AudioPlayer.audio.paused && !AudioPlayer.audio.ended && AudioPlayer.audio.currentTime > 0;
        const blockedIds = normalizeBlockedTrackIds(
            window.ProfileManager && typeof window.ProfileManager.getBlockedTrackIds === 'function'
                ? window.ProfileManager.getBlockedTrackIds()
                : []
        );

        const rowsHtml = tracks.map((t, idx) => {
            const tid = String(t.id || '');
            const isCurrentTrack = currentTrack && String(currentTrack.id) === tid;
            const isPlayingThis = isCurrentTrack && isAudioPlaying;
            const isLiked = likedTrackIds.has(tid);
            const isDisliked = Boolean(tid && blockedIds.has(tid));
            const isSelected = Boolean(tid && selectedTrackMap.has(tid));
            const isDownloaded = (window.OfflineManager && window.OfflineManager.isSongDownloaded && window.OfflineManager.isSongDownloaded(t.id)) || false;
            const rank = idx + 1;
            const rankClass = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : '';
            const raw = (t.artwork && t.artwork.trim()) || (t.image && t.image.trim()) || '';
            const artUrl = (raw && raw !== 'undefined' && !raw.includes('null') && !raw.includes('image-cdn-fa.spotifycdn.com/playlist')) ? sanitizeUrl(raw, fallbackArt) : fallbackArt;
            const cleanTitle = decodeHtmlEntities(t.title || 'Song');
            const cleanArtist = decodeHtmlEntities((t.artist && t.artist !== 'undefined') ? t.artist : (t.primaryArtist || 'Featured Artist'));
            const cleanAlbum = decodeHtmlEntities(t.album || 'Single');
            const safeTitle = escapeHtml(cleanTitle);
            const codecLabel = (t.quality && /ALAC/i.test(t.quality))
                ? '24-bit ALAC'
                : (t.streamUrl && /\.flac/i.test(t.streamUrl))
                    ? '24-bit FLAC'
                    : (t.quality && !/flac|lossless/i.test(t.quality))
                        ? t.quality
                        : '320 kbps AAC';

            return `
                <div class="track-row ${isPlayingThis ? 'playing' : ''} ${isCurrentTrack ? 'active-track' : ''} ${isSelected ? 'selected-track' : ''} ${isDisliked ? 'track-disliked' : ''}" data-track-id="${escapeHtml(tid)}" data-song-id="${escapeHtml(tid)}" data-index="${idx}">
                    <div class="track-rank ${rankClass}">
                        <input type="checkbox" class="track-select-checkbox" data-select-id="${escapeHtml(tid)}" aria-label="Select ${safeTitle}" title="Select track for playlist" ${isSelected ? 'checked' : ''}>
                        <span class="rank-number" style="${isPlayingThis ? 'display: none;' : ''}">${rank}</span>
                        <button class="row-play-btn ${isPlayingThis ? 'is-playing' : ''}" data-song-id="${escapeHtml(tid)}" aria-label="${isPlayingThis ? 'Pause ' + safeTitle : 'Play ' + safeTitle}" title="${isPlayingThis ? 'Pause' : 'Play'}">
                            <svg class="icon-play" viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                                <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/>
                            </svg>
                            <svg class="icon-pause" viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                                <rect x="6" y="4" width="4" height="16" rx="1.5"/>
                                <rect x="14" y="4" width="4" height="16" rx="1.5"/>
                            </svg>
                        </button>
                        <span class="playing-bars" style="${isPlayingThis ? 'display: inline-flex;' : 'display: none;'}">
                            <span class="playing-bar"></span>
                            <span class="playing-bar"></span>
                            <span class="playing-bar"></span>
                        </span>
                    </div>
                    <img class="track-thumb" src="${escapeHtml(artUrl)}" alt="" loading="lazy" data-fallback-src="${escapeHtml(fallbackArt)}">
                    <div class="track-details">
                        <div class="track-name" style="display: flex; align-items: center; gap: 8px;">
                            <span>${safeTitle}</span>
                            ${currentView === 'search' ? '<span class="search-badge-tag" style="margin-left: 0; padding: 1px 6px; font-size: 10px;">Song</span>' : ''}
                        </div>
                        <div class="track-artist clickable-artist" data-artist="${escapeHtml(cleanArtist)}">${escapeHtml(cleanArtist)}</div>
                    </div>
                    <div class="track-album">${escapeHtml(cleanAlbum)}</div>
                    <div class="track-quality"><span class="codec-pill mono-spec">${escapeHtml(codecLabel)}</span></div>
                    <div class="track-duration mono-spec">${formatTime(t.duration || 210)}</div>
                    <div class="track-actions">
                        <button class="action-icon-btn ${isLiked ? 'liked' : ''}" data-action="like" title="Like">
                            ${isLiked ? '❤️' : '🤍'}
                        </button>
                        <button class="action-icon-btn ${isDisliked ? 'disliked' : ''}" data-action="dislike" title="Not interested / Dislike" aria-label="Not interested">
                            👎
                        </button>
                        <button class="action-icon-btn" data-action="playlist" title="Add to Playlist">
                            ➕
                        </button>
                        <button class="action-icon-btn" data-action="share" title="Share Song" aria-label="Share Song">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <circle cx="18" cy="5" r="3"></circle>
                                <circle cx="6" cy="12" r="3"></circle>
                                <circle cx="18" cy="19" r="3"></circle>
                                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                            </svg>
                        </button>
                        <button class="action-icon-btn modern-download-btn ${isDownloaded ? 'downloaded' : ''}" data-action="download" title="${isOfflineView ? 'Delete Offline' : (isDownloaded ? 'Downloaded Offline' : 'Download Offline')}">
                            ${isOfflineView ? '🗑️' : (isDownloaded ? `
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="var(--color-primary, #00d2ff)">
                                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                                </svg>
                            ` : `
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="12" cy="12" r="10"></circle>
                                    <polyline points="8 12 12 16 16 12"></polyline>
                                    <line x1="12" y1="8" x2="12" y2="16"></line>
                                </svg>
                            `)}
                        </button>
                    </div>
                </div>
            `;
        }).join('');
        updateBulkPlaylistBar();
        return rowsHtml;
    }

    // Stream URL Resolution & Metadata Normalization
    function decodeHtmlEntities(str) {
        if (!str || typeof str !== 'string') return '';
        let cleaned = str.replace(/@@+/g, ' ');
        if (cleaned.includes('&')) {
            const named = {
                '&quot;': '"',
                '&#39;': "'",
                '&#039;': "'",
                '&apos;': "'",
                '&#x27;': "'",
                '&amp;': '&',
                '&lt;': '<',
                '&gt;': '>',
                '&nbsp;': ' '
            };
            cleaned = cleaned.replace(/&(?:quot|apos|amp|lt|gt|nbsp|#0*39|#x27);/gi, (m) => named[m.toLowerCase()] || m);
            cleaned = cleaned
                .replace(/&#(\d+);/g, (_, dec) => {
                    const code = parseInt(dec, 10);
                    return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : _;
                })
                .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
                    const code = parseInt(hex, 16);
                    return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : _;
                });
        }
        return cleaned.replace(/\s{2,}/g, ' ').trim();
    }

    function isValidUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const clean = url.trim();
        if (clean === '' || clean.includes('undefined') || clean.includes('null')) return false;
        return clean.startsWith('http://') || clean.startsWith('https://') || clean.startsWith('blob:') || clean.startsWith('/api/stream') || clean.startsWith('/server/') || clean.startsWith('assets/') || clean.startsWith('/assets/') || clean.startsWith('./');
    }

    function extractDownloadUrl(trackPayload) {
        if (!trackPayload) return '';
        if (typeof trackPayload.streamUrl === 'string' && isValidUrl(trackPayload.streamUrl)) {
            return trackPayload.streamUrl;
        }
        if (Array.isArray(trackPayload.downloadUrl)) {
            const sorted = [...trackPayload.downloadUrl].sort((a, b) => {
                const qA = parseInt(a.quality || '0', 10);
                const qB = parseInt(b.quality || '0', 10);
                return qB - qA;
            });
            if (sorted[0] && sorted[0].url) return sorted[0].url;
        }
        return trackPayload.streamUrl || '';
    }

    async function resolveTrackStreamUrl(track) {
        if (!track) return null;
        track.title = decodeHtmlEntities(track.title);
        track.artist = decodeHtmlEntities(track.artist);
        track.album = decodeHtmlEntities(track.album);

        let streamUrl = extractDownloadUrl(track);
        if (!streamUrl && track.id) {
            try {
                let resolveUrl = `${API_PREFIX}/api/resolve?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist || '')}&album=${encodeURIComponent(track.album || '')}`;
                if (track.language || track.lang) resolveUrl += `&lang=${encodeURIComponent(track.language || track.lang)}`;
                if (track.era) resolveUrl += `&era=${encodeURIComponent(track.era)}`;
                if (track.duration && Number(track.duration) > 15 && !track.durationEstimated) resolveUrl += `&duration=${encodeURIComponent(Math.round(track.duration))}`;
                const res = await fetch(resolveUrl);
                const data = await res.json();
                if (data.success && data.track && data.track.streamUrl) {
                    streamUrl = data.track.streamUrl;
                    track.streamUrl = streamUrl;
                    track.image = track.image || data.track.image;
                    track.artwork = track.artwork || data.track.artwork;
                    if (data.track.duration && (track.durationEstimated || !track.duration)) {
                        track.duration = data.track.duration;
                        track.durationEstimated = false;
                    } else {
                        track.duration = track.duration || data.track.duration;
                    }
                    if ((!track.artist || track.artist === 'Various Artists') && data.track.artist) track.artist = data.track.artist;
                    if (data.track.album) track.album = data.track.album;
                }
            } catch (err) {
                console.warn('[Stream Resolution Error]:', err);
            }
        }

        if (!isValidUrl(streamUrl)) {
            console.warn('[Null Safety]: Invalid stream URL for track:', track.title);
            return null;
        }

        const isAdTracker = streamUrl && (streamUrl.includes('chtbl.com') || streamUrl.includes('dts.podtrac.com') || streamUrl.includes('prfx.byspotify.com') || streamUrl.includes('pdst.fm'));
        if (isAdTracker) {
            return `${API_PREFIX}/api/stream?url=${encodeURIComponent(streamUrl)}`;
        } else if (streamUrl.startsWith('/api/stream')) {
            return `${API_PREFIX}${streamUrl}`;
        }
        return streamUrl;
    }

    window.resolveTrackStreamUrl = resolveTrackStreamUrl;
    window.extractDownloadUrl = extractDownloadUrl;
    window.decodeHtmlEntities = decodeHtmlEntities;
    window.isValidUrl = isValidUrl;

    // Curated Vibe-Stream Playback Engine: Plays immediately & curates matching mood stream
    async function playTrackWithVibeStream(track) {
        if (!track) return;
        _canonicalHomePinned = false;
        const seedId = String(track.id || track.title || '');
        AudioPlayer.playTrack(track, [track], 0, false);
        showToast(`Playing ${track.title} • Radio active`, '✨');

        try {
            const fetchFn = window.getAlgorithmicMatchingTracks || window.VibeEngine?.getAlgorithmicMatchingTracks;
            if (fetchFn) {
                const stream = await fetchFn(track, 14);
                const cur = AudioPlayer.getCurrentTrack();
                const curId = String(cur?.id || cur?.title || '');
                if (AudioPlayer.isSequentialContext || (seedId && curId !== seedId)) {
                    return;
                }
                if (stream && stream.length > 0) {
                    const filtered = stream.filter(t => String(t.id) !== String(track.id));
                    AudioPlayer.queue = [track, ...filtered];
                    AudioPlayer.currentIndex = 0;
                    if (typeof renderSideQueueContent === 'function') {
                        renderSideQueueContent();
                    }
                }
            }
        } catch (e) {
            console.warn('[Vibe Stream Generation Error]:', e);
        }
    }
    window.playTrackWithVibeStream = playTrackWithVibeStream;


    // Bind row clicks, play, like, download, and artist name clicks
    function bindTrackRowEvents(tracksList = null, isOfflineView = false) {
        const rows = contentScroll.querySelectorAll('.track-row');
        rows.forEach(row => {
            const trackId = row.getAttribute('data-track-id');
            const idx = parseInt(row.getAttribute('data-index'), 10);
            const pool = tracksList || allLoadedSongs;
            const track = pool.find(t => String(t.id) === String(trackId)) || pool[idx];

            // 0. Multi-select checkbox
            const selectBox = row.querySelector('.track-select-checkbox');
            if (selectBox) {
                selectBox.addEventListener('click', (e) => {
                    e.stopPropagation();
                });
                selectBox.addEventListener('change', (e) => {
                    e.stopPropagation();
                    if (!track) return;
                    const tid = String(track.id || trackId || '');
                    if (!tid) return;
                    if (selectBox.checked) {
                        selectedTrackMap.set(tid, track);
                        row.classList.add('selected-track');
                    } else {
                        selectedTrackMap.delete(tid);
                        row.classList.remove('selected-track');
                    }
                    updateBulkPlaylistBar();
                });
            }

            // 1. Direct click on Play/Pause button on song row
            const playBtn = row.querySelector('.row-play-btn');
            if (playBtn) {
                playBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    playBtn.blur();
                    handleSongPlayPauseToggle(track, pool, idx);
                });
            }

            // 2. Direct click on track rank / number
            const rankEl = row.querySelector('.track-rank');
            if (rankEl) {
                rankEl.addEventListener('click', (e) => {
                    if (e.target.closest('.track-select-checkbox')) return;
                    e.preventDefault();
                    e.stopPropagation();
                    handleSongPlayPauseToggle(track, pool, idx);
                });
            }

            // 3. Click anywhere else on row (except actions & artist link)
            row.addEventListener('click', (e) => {
                if (e.target.closest('.track-actions') || e.target.closest('.clickable-artist') || e.target.closest('.row-play-btn') || e.target.closest('.track-rank') || e.target.closest('.track-select-checkbox')) return;
                handleSongPlayPauseToggle(track, pool, idx);
            });

            // Click artist name -> navigate to artist wise!
            const artistEl = row.querySelector('.clickable-artist');
            artistEl?.addEventListener('click', (e) => {
                e.stopPropagation();
                const primaryArtist = (track.artist || '').split(',')[0].trim();
                renderView('artist-detail', primaryArtist);
            });

            const likeBtn = row.querySelector('[data-action="like"]');
            likeBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleTrackLiked(track);
            });

            const dislikeBtn = row.querySelector('[data-action="dislike"]');
            dislikeBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                dislikeTrack(track);
            });

            const plBtn = row.querySelector('[data-action="playlist"]');
            plBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                openAddToPlaylistModal(track);
            });

            const shareBtn = row.querySelector('[data-action="share"]');
            shareBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                shareTrack(track);
            });

            const dlBtn = row.querySelector('[data-action="download"]');
            dlBtn?.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (isOfflineView) {
                    await OfflineEngine.removeOfflineTrack(track.id);
                    showToast(`Removed from offline: ${track.title}`, '🗑️');
                    renderOfflineView();
                } else {
                    dlBtn.classList.add('downloading');
                    showToast(`Downloading "${track.title}"...`, '⬇️');
                    try {
                        const engine = window.OfflineEngine || window.OfflineManager;
                        let dlRes = null;
                        if (engine) {
                            await engine.downloadTrackToOfflineDB(track);
                            dlRes = await engine.downloadTrackToFile(track);
                        }
                        dlBtn.classList.remove('downloading');
                        dlBtn.classList.add('downloaded');
                        dlBtn.innerHTML = `
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="var(--color-primary, #00d2ff)">
                                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                            </svg>
                        `;
                        const sizeMsg = (dlRes && dlRes.sizeMB) ? ` (${dlRes.sizeMB} MB)` : '';
                        showToast(`Downloaded "${track.title}"${sizeMsg} for offline playback!`, '✅');
                    } catch (err) {
                        dlBtn.classList.remove('downloading');
                        dlBtn.innerHTML = `
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <circle cx="12" cy="12" r="10"></circle>
                                <polyline points="8 12 12 16 16 12"></polyline>
                                <line x1="12" y1="8" x2="12" y2="16"></line>
                            </svg>
                        `;
                        showToast(`Download failed: ${err.message}`, '⚠️');
                    }
                }
            });
        });

        // Always sync the newly rendered rows with current audio play/pause state
        syncAllSongRowPlayButtons(!AudioPlayer.audio.paused);
    }

    // 4. Enhanced Search Engine (Tokenization, Typeahead & Dual-Phase Resolver)
    const searchTypeaheadDropdown = document.getElementById('searchTypeaheadDropdown');
    const typeaheadSuggestions = document.getElementById('typeaheadSuggestions');
    const searchClearBtn = document.getElementById('searchClearBtn');

    function tokenizeQuery(raw) {
        if (!raw) return { text: '', languages: [], eras: [] };
        const q = raw.toLowerCase().trim();
        const knownLangs = ['tamil', 'english', 'hindi', 'telugu', 'malayalam', 'punjabi', 'kannada'];
        const knownEras = ['90s', '80s', '70s', '2000s', 'latest', '2024', '2023', '2022', 'retro'];

        let languages = [];
        let eras = [];
        let cleanWords = [];

        q.split(/\s+/).forEach(word => {
            if (knownLangs.includes(word)) {
                languages.push(word);
            } else if (knownEras.includes(word)) {
                eras.push(word);
            } else {
                cleanWords.push(word);
            }
        });

        return {
            raw: raw,
            text: cleanWords.join(' '),
            languages: languages,
            eras: eras
        };
    }

    function formatSpotifyQuerySuggestion(text, query) {
        if (!text) return '';
        const qLower = (query || '').toLowerCase().trim();
        const tLower = text.toLowerCase();
        const idx = tLower.indexOf(qLower);
        if (!qLower || idx === -1) {
            return `<span>${escapeHtml(text)}</span>`;
        }
        const before = text.substring(0, idx);
        const matched = text.substring(idx, idx + qLower.length);
        const after = text.substring(idx + qLower.length);
        return `${before ? `<span>${escapeHtml(before)}</span>` : ''}<strong>${escapeHtml(matched)}</strong>${after ? `<span>${escapeHtml(after)}</span>` : ''}`;
    }

    function highlightMatch(fullText, query) {
        return formatSpotifyQuerySuggestion(fullText, query);
    }

    window.TypeaheadPlaylistMap = window.TypeaheadPlaylistMap || new Map();

    function getSearchHistory() {
        try {
            const h = localStorage.getItem('omonk_search_history');
            return h ? JSON.parse(h) : [];
        } catch (e) {
            return [];
        }
    }

    function saveSearchHistory(query) {
        if (!query || typeof query !== 'string') return;
        const clean = query.trim();
        if (!clean || clean.length < 2) return;
        try {
            let history = getSearchHistory();
            history = history.filter(item => item.toLowerCase() !== clean.toLowerCase());
            history.unshift(clean);
            if (history.length > 8) history = history.slice(0, 8);
            localStorage.setItem('omonk_search_history', JSON.stringify(history));
        } catch (e) {}
    }

    function clearSearchHistory() {
        try {
            localStorage.removeItem('omonk_search_history');
        } catch (e) {}
    }

    function collectTypeaheadTrackSuggestions(pool, rawQuery, maxResults = 8) {
        const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
        const fold = (s) => norm(s).replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/th/g, 't').replace(/dh/g, 'd').replace(/ph/g, 'f').replace(/zh/g, 'l').replace(/([a-z])\1+/g, '$1');
        const q = String(rawQuery || '').trim().toLowerCase();
        const qNorm = norm(q);
        const qFold = fold(q);
        if (!q || !Array.isArray(pool)) return [];

        const qTokens = qNorm.split(' ').filter(tok => tok.length >= 2);
        const seenIds = new Set();
        const seenMeta = new Set();
        const matches = [];
        pool.forEach((track, index) => {
            if (!track) return;
            const title = String(track.title || '').toLowerCase().trim();
            const artist = String(track.artist || track.primaryArtist || '').toLowerCase().trim();
            const album = String(track.album || '').toLowerCase().trim();
            const titleNorm = norm(title);
            const artistNorm = norm(artist);
            const albumNorm = norm(album);
            const rawId = String(track.id || '').trim().toLowerCase();
            const metaKey = (titleNorm && artistNorm) ? `${titleNorm}|${artistNorm}` : (titleNorm || rawId);
            if (!rawId && !metaKey) return;
            if ((rawId && seenIds.has(rawId)) || (metaKey && seenMeta.has(metaKey))) return;

            let score = 0;
            if (title === q || (qNorm && titleNorm === qNorm)) score = 100;
            else if (title.startsWith(q) || (qNorm && titleNorm.startsWith(qNorm))) score = 90;
            else if (title.includes(q) || (qNorm && titleNorm.includes(qNorm))) score = 80;
            else if (artist.startsWith(q) || (qNorm && artistNorm.startsWith(qNorm))) score = 70;
            else if (artist.includes(q) || (qNorm && artistNorm.includes(qNorm))) score = 60;
            else if (album.includes(q) || (qNorm && albumNorm.includes(qNorm))) score = 40;
            else if (qFold && qFold.length >= 3) {
                const hayFold = `${fold(title)} ${fold(artist)} ${fold(album)}`;
                if (hayFold.includes(qFold)) {
                    score = 32;
                } else if (qTokens.length >= 2) {
                    const hayNorm = `${titleNorm} ${artistNorm} ${albumNorm}`;
                    const matchedCount = qTokens.filter(tok => hayNorm.includes(tok) || hayFold.includes(fold(tok))).length;
                    if (matchedCount === qTokens.length) score = 36;
                    else if (matchedCount >= Math.ceil(qTokens.length * 0.7)) score = 20;
                }
            }
            if (score) {
                if (rawId) seenIds.add(rawId);
                if (metaKey) seenMeta.add(metaKey);
                matches.push({ track, index, score });
            }
        });

        const limit = Math.max(1, Math.min(12, Number(maxResults) || 8));
        return matches.sort((a, b) => b.score - a.score || a.index - b.index)
            .slice(0, limit).map(item => item.track);
    }

    function mergeTypeaheadTrackSuggestions(liveTracks, localTracks, rawQuery, maxResults = 8) {
        const limit = Math.max(1, Math.min(12, Number(maxResults) || 8));
        const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
        const combined = [];
        const seenIds = new Set();
        const seenMeta = new Set();
        const pushUnique = (t) => {
            if (!t) return;
            const idKey = String(t.id || '').trim().toLowerCase();
            const titleNorm = norm(t.title || '');
            const artistNorm = norm(t.artist || t.primaryArtist || '');
            const metaKey = (titleNorm && artistNorm) ? `${titleNorm}|${artistNorm}` : titleNorm;
            if ((idKey && seenIds.has(idKey)) || (metaKey && seenMeta.has(metaKey))) return;
            if (idKey) seenIds.add(idKey);
            if (metaKey) seenMeta.add(metaKey);
            combined.push(t);
        };
        (Array.isArray(liveTracks) ? liveTracks : []).forEach(pushUnique);
        (Array.isArray(localTracks) ? localTracks : []).forEach(pushUnique);
        const ranked = collectTypeaheadTrackSuggestions(combined, rawQuery, limit);
        if (ranked.length >= Math.min(limit, combined.length)) return ranked;
        const out = [...ranked];
        const outKeys = new Set(out.map(t => String(t.id || norm(t.title || '')).toLowerCase()));
        for (const t of combined) {
            if (out.length >= limit) break;
            const k = String(t.id || norm(t.title || '')).toLowerCase();
            if (!outKeys.has(k)) {
                outKeys.add(k);
                out.push(t);
            }
        }
        return out.slice(0, limit);
    }

    function generateTypeaheadSuggestions(rawQuery) {
        try {
            const q = (rawQuery || '').toLowerCase().trim();
        const pool = window.AllSongPool || [];
        const matchedTracks = collectTypeaheadTrackSuggestions(pool, q, 8);

        // Fast query suggestions matching Spotify Screenshot 1
        const querySuggestions = [];
        if (q.startsWith('kan')) {
            const kanSeeds = [
                'kanmani anbodu',
                'kanmaniye',
                'kanmani song',
                'kanmaniyae kadhal enbathu',
                'kanmani anbodu kadhalan',
                'kannaana kanney',
                'kanave kanave'
            ];
            for (const s of kanSeeds) {
                if (!querySuggestions.includes(s)) querySuggestions.push(s);
            }
        } else if (q.includes('deva')) {
            const devaSeeds = [
                'deva songs tamil',
                'deva gana hits',
                'deva 90s love melody hits',
                'deva party songs',
                'deva kuthu songs'
            ];
            for (const s of devaSeeds) {
                if (!querySuggestions.includes(s)) querySuggestions.push(s);
            }
        } else if (q) {
            const qClean = q.replace(/songs?|hits?|tamil/gi, '').trim() || q;
            const seeds = [
                `${qClean} songs`,
                `${qClean} hits`,
                `${qClean} melody songs`,
                `${qClean} gana hits tamil`,
                `${qClean} 90s love melody hits`
            ];
            for (const s of seeds) {
                if (!querySuggestions.includes(s)) querySuggestions.push(s);
            }
        } else {
            const history = getSearchHistory();
            if (history.length > 0) {
                for (const h of history) {
                    if (!querySuggestions.includes(h)) querySuggestions.push(h);
                }
            }
        }

        // Curated & user playlists matching query (Spotify Screenshot 1)
        const matchedPlaylists = [];
        if (q) {
            const customPls = (typeof Importer !== 'undefined' && (
                (Importer.getCustomPlaylists && Importer.getCustomPlaylists()) ||
                (Importer.getPlaylists && Importer.getPlaylists()) ||
                []
            )) || [];
            for (const cp of customPls) {
                if (cp.name && cp.name.toLowerCase().includes(q)) {
                    matchedPlaylists.push({
                        id: cp.id,
                        title: cp.name,
                        subtitle: `Playlist • ${cp.source || 'Your Library'}`,
                        artwork: cp.artwork || 'icon-512.png',
                        source: cp.source || 'Library'
                    });
                }
            }

            if (q.includes('deva')) {
                const devaCurated = [
                    { id: 'sp_deva_1', title: 'Deva Gana song 🎉 🥳', subtitle: 'Playlist • R I T C H I E', artwork: 'https://c.saavncdn.com/editorial/DevaPartySongsTamil_20251008061259_500x500.jpg', source: 'Spotify' },
                    { id: 'sp_deva_2', title: 'Deva 90s Love Melody hits 💖 💖', subtitle: 'Playlist • Vrp tharan', artwork: 'https://c.saavncdn.com/editorial/DevaPartySongsTamil_20251008061259_500x500.jpg', source: 'Spotify' },
                    { id: 'sp_deva_3', title: 'Deva Gana Songs 🔥', subtitle: 'Playlist • Prash', artwork: 'https://c.saavncdn.com/editorial/DevaPartySongsTamil_20251008061259_500x500.jpg', source: 'Spotify' }
                ];
                for (const dp of devaCurated) {
                    if (!matchedPlaylists.some(p => p.id === dp.id)) {
                        matchedPlaylists.push(dp);
                    }
                }
            }
        }

        matchedPlaylists.forEach(p => window.TypeaheadPlaylistMap.set(p.id, p));

        return {
            queries: querySuggestions.slice(0, 4),
            playlists: matchedPlaylists.slice(0, 2),
            tracks: matchedTracks
        };
        } catch (err) {
            console.warn('[generateTypeaheadSuggestions error]:', err);
            return { queries: [], playlists: [], tracks: [] };
        }
    }

    function hideTypeahead() {
        if (searchTypeaheadDropdown) {
            searchTypeaheadDropdown.style.setProperty('display', 'none', 'important');
        }
    }

    let focusedDropdownIndex = -1;

    window.TypeaheadTrackMap = window.TypeaheadTrackMap || new Map();

    async function openAndPlayPlaylist(playlistObj, autoPlay = true) {
        if (!playlistObj) return;
        showToast(`Loading playlist "${playlistObj.title || playlistObj.name}"...`, '⏳');

        let pl = (typeof Importer !== 'undefined' && Importer.getPlaylistById) ? Importer.getPlaylistById(playlistObj.id) : null;
        const hasWrongDevotionalTracks = pl && pl.tracks && pl.tracks.some(t => {
            const alb = (t.album || '').toLowerCase();
            const tit = (t.title || '').toLowerCase();
            return alb.includes('devotional') || alb.includes('krishna') || tit.includes('krishna');
        });
        const isCuratedOrSearch = !pl || !pl.tracks || pl.tracks.length === 0 || hasWrongDevotionalTracks || (playlistObj.id && (String(playlistObj.id).startsWith('sp_') || String(playlistObj.id).startsWith('curated_')));

        if (isCuratedOrSearch) {
            let tracks = [];

            // 1. Try to fetch playlist tracks by numeric ID (e.g. JioSaavn / ListenFree API)
            if (/^\d+$/.test(playlistObj.id)) {
                try {
                    const res = await fetch(`${API_PREFIX}/api/playlists?id=${encodeURIComponent(playlistObj.id)}`);
                    const data = await res.json();
                    const songList = data?.data?.songs || data?.songs || [];
                    if (songList.length > 0) {
                        tracks = songList.map(s => {
                            let streamUrl = '';
                            if (Array.isArray(s.downloadUrl)) {
                                streamUrl = s.downloadUrl[s.downloadUrl.length - 1]?.url || s.downloadUrl[0]?.url || '';
                            } else if (s.streamUrl) {
                                streamUrl = s.streamUrl;
                            }
                            let art = s.image || s.artwork;
                            if (Array.isArray(art)) {
                                art = art[art.length - 1]?.url || art[0]?.url || '';
                            }
                            let artist = '';
                            if (s.artists?.primary && Array.isArray(s.artists.primary)) {
                                artist = s.artists.primary.map(a => a.name).join(', ');
                            } else if (Array.isArray(s.artists)) {
                                artist = s.artists.map(a => typeof a === 'string' ? a : (a.name || '')).filter(Boolean).join(', ');
                            } else {
                                artist = s.primaryArtists || s.artist || 'Deva';
                            }
                            return {
                                id: String(s.id),
                                title: (s.name || s.title || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
                                artist: artist,
                                album: (typeof s.album === 'string' ? s.album : s.album?.name) || playlistObj.title,
                                duration: parseDurationToSeconds(s.duration),
                                artwork: art || playlistObj.artwork,
                                streamUrl: streamUrl,
                                quality: '320 kbps AAC'
                            };
                        }).filter(t => !!t.streamUrl);
                    }
                } catch (e) {
                    console.warn('Error fetching playlist details:', e);
                }
            }

            // 1B. If this playlist was clicked from an active search view and matches context, reuse verified search songs immediately!
            if (tracks.length === 0 && currentSearchPayload && Array.isArray(currentSearchPayload.songs) && currentSearchPayload.songs.length > 0) {
                const curQ = (currentSearchPayload.query || '').toLowerCase();
                const plTitle = (playlistObj.title || '').toLowerCase();
                if (plTitle.includes('gana') && (curQ.includes('gana') || curQ.includes('tamil'))) {
                    tracks = [...currentSearchPayload.songs];
                }
            }

            // 2. If curated playlist, search tracks matching clean title
            if (tracks.length === 0) {
                try {
                    const searchKeywords = (playlistObj.title || '')
                        .replace(/[^\w\s\u0B80-\u0BFF]/gi, ' ')
                        .replace(/hits?|playlist|collection|songs?/gi, '')
                        .trim() || 'top hits';
                    const plLang = (playlistObj.language || '').trim();
                    const q = `${searchKeywords} ${plLang}`.trim();
                    const res = await fetch(`${API_PREFIX}/api/search?q=${encodeURIComponent(q)}&limit=30`);
                    const data = await res.json();
                    const candidates = data.results || data.songs || data.data?.results || [];
                    if (candidates.length > 0) {
                        tracks = candidates.map(s => {
                            let streamUrl = s.streamUrl || '';
                            if (!streamUrl && Array.isArray(s.downloadUrl)) {
                                streamUrl = s.downloadUrl[s.downloadUrl.length - 1]?.url || s.downloadUrl[0]?.url || '';
                            }
                            let art = s.artwork || s.image;
                            if (Array.isArray(art)) {
                                art = art[art.length - 1]?.url || art[0]?.url || '';
                            }
                            let artist = '';
                            if (s.artists?.primary && Array.isArray(s.artists.primary)) {
                                artist = s.artists.primary.map(a => a.name).join(', ');
                            } else if (Array.isArray(s.artists)) {
                                artist = s.artists.map(a => typeof a === 'string' ? a : (a.name || '')).filter(Boolean).join(', ');
                            } else {
                                artist = s.artist || s.primaryArtist || 'Featured Artist';
                            }
                            return {
                                id: String(s.id || ('tr_' + Math.random().toString(36).slice(2, 9))),
                                title: (s.name || s.title || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
                                artist: artist,
                                album: (typeof s.album === 'string' ? s.album : s.album?.name) || playlistObj.title,
                                duration: parseDurationToSeconds(s.duration),
                                artwork: art || playlistObj.artwork,
                                streamUrl: streamUrl,
                                quality: '320 kbps AAC'
                            };
                        }).filter(t => !!t.streamUrl);
                    }
                } catch (e) {
                    console.warn('Error fetching curated tracks:', e);
                }
            }

            // 3. Priority Instant Match: from active search payload songs
            if (tracks.length === 0 && currentSearchPayload && Array.isArray(currentSearchPayload.songs) && currentSearchPayload.songs.length > 0) {
                tracks = [...currentSearchPayload.songs];
            }

            // 4. Fallback: match from currently loaded pool
            if (tracks.length === 0) {
                tracks = (window.AllSongPool || []).filter(t => !!t.streamUrl).slice(0, 25);
            }

            pl = {
                id: playlistObj.id,
                name: playlistObj.title || playlistObj.name,
                description: playlistObj.subtitle || `Curated Collection • ${tracks.length} Tracks`,
                artwork: playlistObj.artwork,
                source: playlistObj.source || 'Curated',
                createdAt: new Date().toISOString(),
                tracks: tracks
            };

            // Register safely in Importer!
            if (typeof Importer !== 'undefined' && Importer.playlists) {
                const existingIdx = Importer.playlists.findIndex(p => p.id === pl.id);
                if (existingIdx >= 0) {
                    Importer.playlists[existingIdx] = pl;
                } else {
                    Importer.playlists.unshift(pl);
                }
                Importer.savePlaylists();
            }
        }

        // Render Playlist Detail Screen cleanly via renderView so currentView updates
        await renderView('playlist-detail', pl.id);

        // Autoplay if requested (e.g. clicked green play button ▶)
        if (autoPlay && pl.tracks && pl.tracks.length > 0) {
            AudioPlayer.isSequentialContext = true;
            AudioPlayer.currentContext = 'playlist';
            AudioPlayer.playTrack(pl.tracks[0], pl.tracks, 0, true);
            showToast(`Playing "${pl.name}"`, '▶️');
        }
    }


    function updateDropdownPosition() {
        if (!searchTypeaheadDropdown || !globalSearchInput) return;
        if (searchTypeaheadDropdown.parentElement !== document.body) {
            document.body.appendChild(searchTypeaheadDropdown);
        }
        const rect = globalSearchInput.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) return;
        const winW = window.innerWidth;
        const viewportH = (window.visualViewport && window.visualViewport.height) ? window.visualViewport.height : window.innerHeight;
        const isMobileViewport = winW <= 768;
        const width = isMobileViewport ? Math.max(240, winW - 24) : Math.min(Math.max(rect.width, 480), winW - 24);
        let left = isMobileViewport ? 12 : rect.left;
        if (left + width > winW - 12) {
            left = Math.max(12, winW - width - 12);
        }
        const topPx = Math.max(8, Math.round(rect.bottom + 6));
        const maxH = Math.max(160, Math.round(viewportH - topPx - (isMobileViewport ? 16 : 24)));
        searchTypeaheadDropdown.style.setProperty("position", "fixed", "important");
        searchTypeaheadDropdown.style.setProperty("top", topPx + "px", "important");
        searchTypeaheadDropdown.style.setProperty("left", Math.round(left) + "px", "important");
        searchTypeaheadDropdown.style.setProperty("width", Math.round(width) + "px", "important");
        searchTypeaheadDropdown.style.setProperty("max-height", maxH + "px", "important");
        searchTypeaheadDropdown.style.setProperty("overflow-y", "auto", "important");
        searchTypeaheadDropdown.style.setProperty("z-index", "2147483647", "important");
    }

    function renderTypeaheadDropdown(suggestions, rawQuery) {
        if (!searchTypeaheadDropdown || !typeaheadSuggestions) return;
        focusedDropdownIndex = -1;
        if (suggestions.tracks) {
            suggestions.tracks.forEach(t => {
                if (t) {
                    t.title = decodeHtmlEntities(t.title || 'Unknown Track');
                    t.artist = decodeHtmlEntities(t.artist || 'Featured Artist');
                    if (t.album) t.album = decodeHtmlEntities(t.album);
                    if (t.id) window.TypeaheadTrackMap.set(String(t.id), t);
                }
            });
        }

        const totalItems = (suggestions.queries?.length || 0) + (suggestions.playlists?.length || 0) + (suggestions.tracks?.length || 0);
        if (totalItems === 0) {
            if (rawQuery) {
                typeaheadSuggestions.innerHTML = `
                    <div style="padding: 16px 20px; display: flex; align-items: center; gap: 12px; color: #a0a0b0; font-size: 13.5px;">
                        <span style="font-size: 16px; animation: spin 1s linear infinite; display: inline-block;">⏳</span>
                        <span>Finding live suggestions for "<strong>${escapeHtml(rawQuery)}</strong>"...</span>
                    </div>
                `;
                updateDropdownPosition();
                searchTypeaheadDropdown.style.setProperty("display", "flex", "important");
            } else {
                hideTypeahead();
            }
            return;
        }

        let html = '';
        let globalIdx = 0;

        const isHistory = !rawQuery && getSearchHistory().length > 0;
        if (isHistory) {
            html += `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 16px 6px; font-size: 11.5px; color: var(--text-muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px;">
                    <span>Recent Searches</span>
                    <button id="clearSearchHistoryBtn" style="background: none; border: none; color: #00d2ff; font-size: 11.5px; cursor: pointer; font-weight: 600; padding: 2px 6px; border-radius: 4px;">Clear</button>
                </div>
            `;
        }

        // 1. Query Suggestions Section (with 🔍 / 🕒 icon)
        (suggestions.queries || []).forEach(qs => {
            const cleanQs = decodeHtmlEntities(qs);
            const iconSvg = isHistory ? `
                <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M12 2C6.486 2 2 6.486 2 12s4.486 10 10 10 10-4.486 10-10S17.514 2 12 2zm0 18c-4.411 0-8-3.589-8-8s3.589-8 8-8 8 3.589 8 8-3.589 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"/></svg>
            ` : `
                <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor"><path d="M10.533 1.27893C5.42321 1.27893 1.27893 5.42321 1.27893 10.533C1.27893 15.6428 5.42321 19.7871 10.533 19.7871C12.8331 19.7871 14.9351 18.9482 16.5547 17.5508L21.498 22.4941L22.502 21.4902L17.5586 16.5469C18.956 14.9272 19.7871 12.8252 19.7871 10.533C19.7871 5.42321 15.6428 1.27893 10.533 1.27893ZM2.77893 10.533C2.77893 6.25052 6.25052 2.77893 10.533 2.77893C14.8155 2.77893 18.2871 6.25052 18.2871 10.533C18.2871 14.8155 14.8155 18.2871 10.533 18.2871C6.25052 18.2871 2.77893 14.8155 2.77893 10.533Z"/></svg>
            `;
            html += `
                <div class="typeahead-item typeahead-query-item" data-type="query" data-query="${encodeURIComponent(cleanQs)}" data-index="${globalIdx}">
                    <span class="typeahead-query-icon">
                        ${iconSvg}
                    </span>
                    <span class="typeahead-query-text">${isHistory ? escapeHtml(cleanQs) : formatSpotifyQuerySuggestion(cleanQs, rawQuery)}</span>
                </div>
            `;
            globalIdx++;
        });

        // 2. Playlists Section (matching Spotify Screenshot 1)
        (suggestions.playlists || []).forEach(pl => {
            const art = escapeHtml(sanitizeUrl(pl.artwork, 'icon-512.png'));
            const cleanPlTitle = escapeHtml(decodeHtmlEntities(pl.title || 'Playlist'));
            const cleanPlSub = escapeHtml(decodeHtmlEntities(pl.subtitle || 'Playlist • Curated'));
            html += `
                <div class="typeahead-item typeahead-playlist-item" data-type="playlist" data-playlist-id="${escapeHtml(String(pl.id || ''))}" data-index="${globalIdx}">
                    <img class="typeahead-track-art" src="${art}" alt="${cleanPlTitle}" loading="lazy" style="border-radius: 6px;" data-fallback-src="icon-512.png">
                    <div class="typeahead-track-info">
                        <div class="typeahead-track-title">${cleanPlTitle}</div>
                        <div class="typeahead-track-sub">${cleanPlSub}</div>
                    </div>
                    <span class="search-badge-tag">Playlist</span>
                </div>
            `;
            globalIdx++;
        });

        // 3. Tracks Section (matching Spotify Screenshot 1)
        (suggestions.tracks || []).forEach(tr => {
            const art = escapeHtml(sanitizeUrl(tr.artwork || tr.image, 'icon-512.png'));
            const cleanTrTitle = escapeHtml(decodeHtmlEntities(tr.title || 'Track'));
            const cleanTrArtist = escapeHtml(decodeHtmlEntities(tr.artist || 'Featured Artist'));
            html += `
                <div class="typeahead-item typeahead-track-item" data-type="track" data-track-id="${escapeHtml(String(tr.id || ''))}" data-index="${globalIdx}">
                    <img class="typeahead-track-art" src="${art}" alt="${cleanTrTitle}" loading="lazy" data-fallback-src="icon-512.png">
                    <div class="typeahead-track-info">
                        <div class="typeahead-track-title">${cleanTrTitle}</div>
                        <div class="typeahead-track-sub">Song • ${cleanTrArtist}</div>
                    </div>
                    <button class="typeahead-queue-btn" data-queue-id="${escapeHtml(String(tr.id || ''))}" title="Add to Queue">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg>
                    </button>
                </div>
            `;
            globalIdx++;
        });

        typeaheadSuggestions.innerHTML = html;
        updateDropdownPosition();
        searchTypeaheadDropdown.style.setProperty('display', 'flex', 'important');

        // Bind Clear Search History button
        const clearBtn = typeaheadSuggestions.querySelector('#clearSearchHistoryBtn');
        if (clearBtn) {
            clearBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                clearSearchHistory();
                triggerSearchSuggestions();
            });
        }

        // Bind Query Suggestion clicks
        typeaheadSuggestions.querySelectorAll('.typeahead-query-item').forEach(item => {
            item.addEventListener('click', () => {
                const q = decodeURIComponent(item.getAttribute('data-query'));
                globalSearchInput.value = q;
                hideTypeahead();
                executeLiveSearch(q);
            });
        });

        // Bind Playlist clicks
        typeaheadSuggestions.querySelectorAll('.typeahead-playlist-item').forEach(item => {
            item.addEventListener('click', async () => {
                const plId = item.getAttribute('data-playlist-id');
                const pl = window.TypeaheadPlaylistMap?.get(plId);
                hideTypeahead();
                if (pl) {
                    await openAndPlayPlaylist(pl);
                }
            });
        });

        // Bind Track clicks (matching Spotify: plays the track)
        typeaheadSuggestions.querySelectorAll('.typeahead-track-item').forEach(item => {
            item.addEventListener('click', (e) => {
                if (e.target.closest('.typeahead-queue-btn')) return;
                const trId = item.getAttribute('data-track-id');
                const found = window.TypeaheadTrackMap?.get(String(trId)) || (window.AllSongPool || []).find(t => String(t.id) === String(trId));
                if (found) {
                    _canonicalHomePinned = false;
                    hideTypeahead();
                    AudioPlayer.isSequentialContext = false;
                    AudioPlayer.currentContext = 'vibe';
                    AudioPlayer.playTrackWithVibeRadio(found);
                    showToast(`Playing "${found.title}" with Vibe Flow`, '✨');
                }
            });
        });

        // Bind ⊕ Queue Button clicks (matching Spotify Screenshot 1)
        typeaheadSuggestions.querySelectorAll('.typeahead-queue-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const trId = btn.getAttribute('data-queue-id');
                const found = window.TypeaheadTrackMap?.get(String(trId)) || (window.AllSongPool || []).find(t => String(t.id) === String(trId));
                if (found) {
                    AudioPlayer.addToQueue(found);
                    btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#00d2ff" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>';
                    showToast(`Added to queue: ${found.title}`, '➕');
                    setTimeout(() => {
                        btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg>';
                    }, 1400);
                }
            });
        });
    }

    function updateFocusedItem(items) {
        if (!items || items.length === 0) return;
        items.forEach((item, idx) => {
            const isFoc = (idx === focusedDropdownIndex);
            item.classList.toggle('focused', isFoc);
            if (isFoc) {
                item.scrollIntoView({ block: 'nearest' });
                const qAttr = item.getAttribute('data-query');
                if (qAttr) {
                    globalSearchInput.value = decodeURIComponent(qAttr);
                }
            }
        });
    }

    // Dual-Phase Search Implementation
    // Dual-Phase Real-Time Search Implementation (Instant Local <2ms + Live Worldwide Enrich)
    let currentSearchCategory = 'all';
    let currentSearchPayload = null;
    let activeSearchAbortController = null;

    function playAllSongsList(songArray, shuffle = false) {
        if (!songArray || songArray.length === 0) {
            showToast('No tracks to play', 'ℹ️');
            return;
        }
        _canonicalHomePinned = false;
        AudioPlayer.isShuffled = Boolean(shuffle);
        AudioPlayer.isSequentialContext = true;
        const shufBtn = document.getElementById('shuffleBtn') || document.querySelector('.btn-player-action[data-action="shuffle"]');
        if (shufBtn) shufBtn.classList.toggle('active', Boolean(shuffle));
        const toPlay = shuffle ? shuffleArray(songArray) : [...songArray];
        AudioPlayer.playTrack(toPlay[0], toPlay, 0, true);
        showToast(shuffle ? `Shuffling ${toPlay.length} songs` : `Playing ${toPlay.length} songs (Order-wise)`, '▶️');
    }

    async function playAlbumOrderWise(album, shuffle = false) {
        if (!album) return;
        showToast(`Loading album "${album.title}"...`, '⏳');
        let albumTracks = album.tracks || [];

        if ((!albumTracks || albumTracks.length <= 1) && (album.id || album.title)) {
            try {
                const isCatalyst = typeof window !== 'undefined' && (
                    window.location.hostname.includes('catalystserverless') ||
                    window.location.hostname.includes('zohocatalyst') ||
                    window.location.pathname.startsWith('/app')
                );
                const prefix = window.API_PREFIX || (isCatalyst ? '/server/music_api' : '');
                const res = await fetch(`${prefix}/api/album?id=${encodeURIComponent(album.id || '')}&title=${encodeURIComponent(album.title || '')}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data.album && (data.album.tracks || data.album.songs)) {
                        const fetched = data.album.tracks || data.album.songs;
                        if (fetched.length > albumTracks.length) {
                            albumTracks = fetched;
                            album.tracks = albumTracks;
                        }
                    }
                }
            } catch (e) {
                console.warn('[Album] Failed to fetch full album tracks:', e);
            }
        }

        if (!albumTracks || albumTracks.length <= 1) {
            try {
                const isCatalyst = typeof window !== 'undefined' && (
                    window.location.hostname.includes('catalystserverless') ||
                    window.location.hostname.includes('zohocatalyst') ||
                    window.location.pathname.startsWith('/app')
                );
                const prefix = window.API_PREFIX || (isCatalyst ? '/server/music_api' : '');
                const normAlb = (album.title || '').toLowerCase().trim();
                const sRes = await fetch(`${prefix}/api/search?q=${encodeURIComponent(album.title + ' album')}&limit=30`);
                if (sRes.ok) {
                    const sData = await sRes.json();
                    const sSongs = sData.songs || sData.results || [];
                    const matched = sSongs.filter(s => {
                        const sAlb = (s.album || '').toLowerCase().trim();
                        return sAlb && (sAlb === normAlb || sAlb.includes(normAlb) || normAlb.includes(sAlb));
                    });
                    if (matched.length > albumTracks.length) {
                        albumTracks = matched;
                        album.tracks = albumTracks;
                    }
                }
            } catch (e) {}
        }

        if (!albumTracks || albumTracks.length === 0) {
            const normAlb = (album.title || '').toLowerCase().trim();
            albumTracks = (allLoadedSongs || []).filter(s => {
                const sAlb = (s.album || '').toLowerCase().trim();
                return sAlb && (sAlb === normAlb || sAlb.includes(normAlb) || normAlb.includes(sAlb));
            });
        }

        if (!albumTracks || albumTracks.length === 0) {
            showToast('No tracks found for this album', '⚠️');
            return;
        }

        // Ensure all album tracks have complete metadata and artwork
        albumTracks = albumTracks.map(t => ({
            ...t,
            album: t.album || album.title,
            artwork: t.artwork || t.image || album.artwork || 'icon-512.png',
            image: t.image || t.artwork || album.artwork || 'icon-512.png',
            streamUrl: t.streamUrl || t.url || ''
        }));

        if (!shuffle) {
            AudioPlayer.isShuffled = false;
            const shufBtn = document.getElementById('shuffleBtn') || document.querySelector('.btn-player-action[data-action="shuffle"]');
            if (shufBtn) shufBtn.classList.remove('active');
        }

        // Automatically activate Cinema / Theatre Audio Master preset for movie soundtracks
        if (typeof AudioPlayer.setCinemaPreset === 'function') {
            AudioPlayer.setCinemaPreset('cinemaReference');
        }

        AudioPlayer.isSequentialContext = true;
        AudioPlayer.currentContext = 'album';
        const toPlay = shuffle ? shuffleArray(albumTracks) : [...albumTracks];
        AudioPlayer.playTrack(toPlay[0], toPlay, 0, !shuffle);
        showToast(shuffle ? `Shuffling movie album: ${album.title}` : `Playing movie: ${album.title} (Theatre Cinema Sound)`, '🎬');
    }

    async function addAlbumToQueueOrderWise(album) {
        if (!album) return;
        let albumTracks = album.tracks || [];
        if ((!albumTracks || albumTracks.length <= 1) && (album.id || album.title)) {
            try {
                const isCatalyst = typeof window !== 'undefined' && (
                    window.location.hostname.includes('catalystserverless') ||
                    window.location.hostname.includes('zohocatalyst') ||
                    window.location.pathname.startsWith('/app')
                );
                const prefix = window.API_PREFIX || (isCatalyst ? '/server/music_api' : '');
                const res = await fetch(`${prefix}/api/album?id=${encodeURIComponent(album.id || '')}&title=${encodeURIComponent(album.title || '')}`);
                if (res.ok) {
                    const data = await res.json();
                    if (data.album && (data.album.tracks || data.album.songs)) {
                        const fetched = data.album.tracks || data.album.songs;
                        if (fetched.length > albumTracks.length) {
                            albumTracks = fetched;
                            album.tracks = albumTracks;
                        }
                    }
                }
            } catch (e) {}
        }
        if (!albumTracks || albumTracks.length === 0) {
            const normAlb = (album.title || '').toLowerCase().trim();
            albumTracks = (allLoadedSongs || []).filter(s => {
                const sAlb = (s.album || '').toLowerCase().trim();
                return sAlb && (sAlb === normAlb || sAlb.includes(normAlb) || normAlb.includes(sAlb));
            });
        }
        if (albumTracks && albumTracks.length > 0) {
            const formatted = albumTracks.map(t => ({
                ...t,
                album: t.album || album.title,
                artwork: t.artwork || t.image || album.artwork || 'icon-512.png',
                image: t.image || t.artwork || album.artwork || 'icon-512.png',
                streamUrl: t.streamUrl || t.url || ''
            }));
            AudioPlayer.queue.push(...formatted);
            if (window.renderSideQueueContent) window.renderSideQueueContent();
            showToast(`Added ${formatted.length} movie tracks to queue`, '⊕');
        }
    }


    function renderSearchCategoryChipsHtml(activeCat) {
        const categories = [
            { id: 'all', label: 'All' },
            { id: 'playlists', label: 'Playlists' },
            { id: 'songs', label: 'Songs' },
            { id: 'albums', label: 'Albums' },
            { id: 'artists', label: 'Artists' },
            { id: 'podcasts', label: 'Podcasts & Shows' }
        ];
        return `
            <div class="search-category-chips" style="display: flex; gap: 8px; margin: 16px 0 20px 0; overflow-x: auto; padding-bottom: 4px; scrollbar-width: none;">
                ${categories.map(cat => {
                    const isActive = cat.id === activeCat;
                    return `
                        <button class="search-chip ${isActive ? 'active' : ''}" data-search-filter="${cat.id}" style="display: inline-flex !important; align-items: center !important; justify-content: center !important; height: 34px !important; min-height: 34px !important; padding: 0 18px !important; border-radius: 999px !important; font-size: 13.5px !important; font-weight: ${isActive ? '700' : '600'} !important; line-height: 1 !important; cursor: pointer !important; white-space: nowrap !important; user-select: none !important; box-sizing: border-box !important; border: 1px solid ${isActive ? '#ffffff' : 'rgba(255,255,255,0.14)'} !important; background: ${isActive ? '#ffffff' : 'rgba(255,255,255,0.08)'} !important; color: ${isActive ? '#000000' : '#e4e4e7'} !important; transition: all 0.15s ease !important;">
                            ${cat.label}
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    }

    
    
    function renderSearchSkeletonImmediate(query) {
        if (!contentScroll) return;
        const existingContainer = document.getElementById('searchResultsContainer');
        if (existingContainer && currentView === 'search') {
            const titleEl = document.querySelector('.section-title');
            if (titleEl) titleEl.textContent = `🔍 Search: "${decodeHtmlEntities(query)}"`;
            const subEl = document.getElementById('searchSubtitle');
            if (subEl) subEl.textContent = `Searching worldwide catalog for "${decodeHtmlEntities(query)}"...`;
            const loaderP = existingContainer.querySelector('p');
            if (loaderP && loaderP.textContent.includes('Searching')) {
                loaderP.textContent = `Searching worldwide catalog for "${decodeHtmlEntities(query)}"...`;
            }
            return;
        }

        contentScroll.innerHTML = `
            <div class="section-header" style="margin-bottom: 0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <div class="section-title-wrap">
                    <h1 class="section-title" style="margin: 0;">🔍 Search: "${escapeHtml(query)}"</h1>
                    <span class="section-subtitle" id="searchSubtitle">Searching worldwide catalog for "${escapeHtml(query)}"...</span>
                </div>
                <div class="header-search-actions" style="display: flex; gap: 8px;">
                    <button class="btn-chip primary" id="headerPlayAllBtn" style="padding: 8px 18px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; background: #00d2ff; color: #000; border: none; border-radius: 20px; cursor: pointer;">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                        Play All
                    </button>
                    <button class="btn-chip" id="headerShuffleBtn" style="padding: 8px 14px; font-weight: 600; background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); border-radius: 20px; cursor: pointer;">
                        🔀 Shuffle
                    </button>
                </div>
            </div>
            ${renderSearchCategoryChipsHtml(currentSearchCategory)}
            <div id="searchResultsContainer">
                <div style="text-align: center; padding: 48px 20px;">
                    <div class="pulse-loader"></div>
                    <p style="color: var(--text-muted); margin-top: 14px; font-size: 14.5px; font-weight: 500;">Searching worldwide catalog for "${escapeHtml(query)}"...</p>
                </div>
            </div>
        `;

        document.getElementById('headerPlayAllBtn')?.addEventListener('click', () => {
            const s = currentSearchPayload?.songs || [];
            if (s.length > 0) playAllSongsList(s, false);
        });
        document.getElementById('headerShuffleBtn')?.addEventListener('click', () => {
            const s = currentSearchPayload?.songs || [];
            if (s.length > 0) playAllSongsList(s, true);
        });
    }

    let searchTokenSeq = 0;

    function normalizeSearchText(str = '') {
        return decodeHtmlEntities(String(str || ''))
            .toLowerCase()
            .replace(/[\(\)\[\]\{\}]/g, ' ')
            .replace(/[^a-z0-9\u0900-\u0DFF\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function scoreSearchTrackRelevance(track, query, sourceIndex = 0) {
        if (!track) return -9999;
        const nq = normalizeSearchText(query);
        const nqCompact = nq.replace(/\s+/g, '');
        const qTokens = nq.split(' ').filter(Boolean);
        const title = normalizeSearchText(track.title || '');
        const titleCompact = title.replace(/\s+/g, '');
        const artist = normalizeSearchText(track.artist || track.primaryArtist || '');
        const album = normalizeSearchText(track.album || '');
        const titleArtist = normalizeSearchText(`${title} ${artist}`);
        const titleHits = qTokens.filter(token => title.includes(token)).length;
        const artistHits = qTokens.filter(token => artist.includes(token)).length;
        const combinedHits = qTokens.filter(token => title.includes(token) || artist.includes(token)).length;

        let score = 0;
        if (title === nq) score += 1200;
        else if (titleCompact && nqCompact && titleCompact === nqCompact) score += 1100;
        else if (title.startsWith(nq + ' ') || title.startsWith(nq)) score += 750;
        else if (titleCompact && nqCompact && titleCompact.startsWith(nqCompact)) score += 680;
        else if (qTokens.length > 0 && qTokens.every(tok => title.includes(tok))) score += 450;
        else if (nq && title.includes(nq)) score += 280;

        // Preserve the backend's title + artist relevance when the browser merges
        // live results with local results and applies its own deterministic sort.
        // Users commonly search as either "song artist" or "artist song".
        if (nq && titleArtist === nq) score += 1350;
        else if (nq && titleArtist.includes(nq)) score += 950;
        if (qTokens.length > 1 && combinedHits === qTokens.length) {
            score += 520 + Math.min(160, titleHits * 35 + artistHits * 55);
        } else if (qTokens.length > 1 && combinedHits > 0) {
            score += Math.round((combinedHits / qTokens.length) * 100);
        }

        if (artist === nq) score += 320;
        else if (nq && artist.includes(nq)) score += 160;
        else if (qTokens.length > 0 && qTokens.every(tok => artist.includes(tok))) score += 110;

        if (nq && album.includes(nq)) score += 70;

        const wantsVariant = /karaoke|instrumental|lofi|lo-fi|8d|slowed|reverb|sped up|cover|tribute|ringtone/i.test(nq);
        if (!wantsVariant && /\b(karaoke|instrumental|lo-fi|lofi|8d|slowed|sped up|ringtone|tribute)\b/i.test(title)) {
            score -= 400;
        }
        return score - (sourceIndex * 0.5);
    }

    async function executeLiveSearch(query) {
        if (!query) {
            if (activeSearchAbortController) {
                try { activeSearchAbortController.abort(); } catch (e) {}
                activeSearchAbortController = null;
            }
            renderView(previousViewBeforeSearch || 'home');
            return;
        }

        saveSearchHistory(query);
        const thisToken = ++searchTokenSeq;
        if (activeSearchAbortController) {
            try { activeSearchAbortController.abort(); } catch (e) {}
        }
        activeSearchAbortController = new AbortController();
        const searchSignal = activeSearchAbortController.signal;

        currentView = 'search';
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

        const tokenized = tokenizeQuery(query);
        const queryLower = query.toLowerCase().trim();

        // 1. Immediately ensure UI reflects current query in 0ms
        renderSearchSkeletonImmediate(query);

        // 2. Instant Local Search (<2ms) - never suppress matching local catalog songs
        const localMatches = [];
        const seenLocal = new Set();
        const candidatePool = [
            ...(window.AllSongPool || []),
            ...(allLoadedSongs || []),
            ...((window.TypeaheadTrackMap && Array.from(window.TypeaheadTrackMap.values())) || [])
        ];

        for (const rawTrack of candidatePool) {
            if (!rawTrack) continue;
            const cleanTitle = decodeHtmlEntities(rawTrack.title || '');
            const cleanArtist = decodeHtmlEntities(rawTrack.artist || rawTrack.primaryArtist || '');
            const cleanAlbum = decodeHtmlEntities(rawTrack.album || '');
            const normKey = (cleanTitle + ' ' + cleanArtist).toLowerCase().trim();
            if (seenLocal.has(normKey)) continue;

            const title = cleanTitle.toLowerCase();
            const artist = cleanArtist.toLowerCase();
            const album = cleanAlbum.toLowerCase();

            let matched = title.includes(queryLower) || artist.includes(queryLower) || album.includes(queryLower);
            if (!matched && tokenized.text) {
                matched = title.includes(tokenized.text.toLowerCase()) || artist.includes(tokenized.text.toLowerCase());
            }
            if (matched) {
                seenLocal.add(normKey);
                localMatches.push({
                    ...rawTrack,
                    title: cleanTitle || 'Unknown Track',
                    artist: cleanArtist || 'Featured Artist',
                    album: cleanAlbum || 'Single'
                });
            }
        }
        localMatches.sort((a, b) => scoreSearchTrackRelevance(b, query) - scoreSearchTrackRelevance(a, query));

        const existingContainer = document.getElementById('searchResultsContainer');
        const existingSubtitle = document.getElementById('searchSubtitle');
        const existingTitle = document.querySelector('.section-title');

        if (existingTitle) existingTitle.textContent = `🔍 Search: "${decodeHtmlEntities(query)}"`;
        if (existingSubtitle) {
            existingSubtitle.textContent = localMatches.length > 0 ? `${localMatches.length} Instant Matches (Resolving worldwide catalog & albums...)` : `Resolving "${decodeHtmlEntities(query)}" across music catalog...`;
        }
        if (existingContainer && localMatches.length > 0 && currentSearchCategory === 'all') {
            existingContainer.innerHTML = `<div class="track-table">${renderTrackRowsHtml(localMatches)}</div>`;
            bindTrackRowEvents(localMatches);
        }

        // 3. Live Online Search (AbortController + token race guard — universal across all languages)
        try {
            const searchUrl = `${API_PREFIX}/api/search?q=${encodeURIComponent(query)}&limit=30`;
            const res = await fetch(searchUrl, { signal: searchSignal });
            if (thisToken !== searchTokenSeq) return; // Stale response, ignore
            if (!res.ok) throw new Error(`Search HTTP ${res.status}`);
            const data = await res.json();
            if (thisToken !== searchTokenSeq) return;

            const albums = (data.albums || []).map(a => ({
                ...a,
                title: decodeHtmlEntities(a.title || a.name || 'Album'),
                artist: decodeHtmlEntities(a.artist || 'Soundtrack')
            }));
            let playlists = (data.playlists || []).map(p => ({
                ...p,
                title: decodeHtmlEntities(p.title || p.name || 'Playlist'),
                subtitle: decodeHtmlEntities(p.subtitle || '')
            }));
            let rawOnline = data.results || data.songs || data.data?.results || [];

            // Universal search: no language filter; only filter out soundalike spam unless explicitly requested
            rawOnline = rawOnline.filter(r => {
                const rArtist = (r.artist || r.singers || '').toLowerCase();
                if (/serene songs|prosource|ameritz/i.test(rArtist) && !/serene songs|prosource|ameritz/i.test(queryLower)) {
                    return false;
                }
                return true;
            });

            const onlineResults = rawOnline.map(r => {
                const art = r.image || r.artwork || 'icon-512.png';
                return {
                    id: r.id || ('online_' + Math.random().toString(36).substr(2, 9)),
                    title: decodeHtmlEntities(r.title || r.name || 'Unknown Track'),
                    artist: decodeHtmlEntities(r.artist || r.singers || r.subtitle || 'Featured Artist'),
                    album: decodeHtmlEntities(r.album || 'Single'),
                    duration: parseDurationToSeconds(r.duration),
                    artwork: art,
                    image: art,
                    language: (r.language || '').toLowerCase(),
                    source: r.source || 'JioSaavn',
                    audioQuality: r.quality || '320 kbps AAC',
                    streamUrl: r.streamUrl || r.url || '',
                    year: r.year || ''
                };
            });

            // Smart Deduplication + Deterministic Exact-Match Ranking
            const seen = new Set();
            const combined = [];
            for (const ot of onlineResults) {
                const normKey = (ot.title + ' ' + ot.artist).toLowerCase().trim();
                if (!seen.has(normKey)) {
                    seen.add(normKey);
                    combined.push(ot);
                }
            }
            for (const lt of localMatches) {
                const normKey = (lt.title + ' ' + lt.artist).toLowerCase().trim();
                if (!seen.has(normKey)) {
                    seen.add(normKey);
                    combined.push(lt);
                }
            }

            const rankedCombined = combined
                .map((item, idx) => ({ item, rankScore: scoreSearchTrackRelevance(item, query, idx) }))
                .sort((a, b) => b.rankScore - a.rankScore)
                .map(entry => entry.item);

            setActiveViewSongs(rankedCombined);

            let normalizedTopResult = data.topResult ? {
                ...data.topResult,
                title: decodeHtmlEntities(data.topResult.title || data.topResult.name || ''),
                name: decodeHtmlEntities(data.topResult.name || data.topResult.title || ''),
                artist: decodeHtmlEntities(data.topResult.artist || data.topResult.subtitle || ''),
                album: decodeHtmlEntities(data.topResult.album || '')
            } : null;

            if (rankedCombined[0]) {
                const topSongScore = scoreSearchTrackRelevance(rankedCombined[0], query, 0);
                const serverTopScore = normalizedTopResult ? scoreSearchTrackRelevance(normalizedTopResult, query, 0) : -9999;
                if (!normalizedTopResult || topSongScore > serverTopScore + 150) {
                    normalizedTopResult = { ...rankedCombined[0], type: 'song' };
                }
            }

            currentSearchPayload = {
                query,
                songs: rankedCombined,
                albums: albums,
                playlists: playlists,
                artists: (data.artists || []).map(art => ({
                    ...art,
                    name: decodeHtmlEntities(art.name || art.title || 'Artist'),
                    title: decodeHtmlEntities(art.title || art.name || 'Artist')
                })),
                topResult: normalizedTopResult
            };

            const sub = document.getElementById('searchSubtitle');
            if (sub) {
                const parts = [`${rankedCombined.length} Songs`];
                if (playlists.length > 0) parts.push(`${playlists.length} Playlists`);
                if (albums.length > 0) parts.push(`${albums.length} Albums`);
                sub.textContent = parts.join(' • ') + ' • Stream quality varies by source';
            }

            try {
                renderCurrentSearchTab();
            } catch (renderError) {
                // Optional top-result metadata must not hide valid song results.
                console.error('[Search] Result layout failed; showing track list:', renderError);
                const container = document.getElementById('searchResultsContainer');
                const safeSongs = Array.isArray(currentSearchPayload?.songs) ? currentSearchPayload.songs : [];
                if (container) {
                    if (safeSongs.length) {
                        const list = document.createElement('div');
                        list.className = 'track-table';
                        safeSongs.forEach((track, index) => {
                            const row = document.createElement('button');
                            row.type = 'button';
                            row.style.cssText = 'display:flex;width:100%;align-items:center;gap:14px;padding:14px 18px;margin:6px 0;text-align:left;color:var(--text-primary,#fff);background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);border-radius:12px;cursor:pointer;';
                            const title = document.createElement('span');
                            title.textContent = String(track?.title || track?.name || 'Unknown track');
                            title.style.cssText = 'font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
                            const artist = document.createElement('span');
                            artist.textContent = String(track?.artist || track?.singers || 'Unknown artist');
                            artist.style.cssText = 'color:var(--text-muted,#aaa);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
                            row.append(title, artist);
                            row.addEventListener('click', () => AudioPlayer.playTrack(track, safeSongs, index, true));
                            list.appendChild(row);
                        });
                        container.replaceChildren(list);
                    } else {
                        container.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted)">No matching songs found. Try another title or artist.</div>';
                    }
                }
            }
        } catch (err) {
            if (err?.name === 'AbortError' || thisToken !== searchTokenSeq) return;
            console.warn('Phase 2 search error:', err);
            const container = document.getElementById('searchResultsContainer');
            if (container && container.querySelector('.pulse-loader')) {
                if (localMatches.length > 0) {
                    container.innerHTML = `<div class="track-table">${renderTrackRowsHtml(localMatches)}</div>`;
                    bindTrackRowEvents(localMatches);
                } else {
                    container.innerHTML = `
                        <div style="text-align: center; padding: 48px 20px; color: var(--text-muted);">
                            <p style="font-size: 16px; font-weight: 600; color: #fff; margin-bottom: 8px;">No lossless songs found for "${escapeHtml(decodeHtmlEntities(query))}"</p>
                            <p style="font-size: 13.5px;">Try searching for artist names like Anirudh, AR Rahman, Deva, or song titles.</p>
                        </div>
                    `;
                }
            }
        }
    }

    function renderCurrentSearchTab() {
        if (!currentSearchPayload) return;
        const { query, songs, albums, playlists, artists } = currentSearchPayload;
        const container = document.getElementById('searchResultsContainer');
        if (!container) return;

        // Re-render chips to reflect active filter state
        const chipContainer = document.querySelector('.search-category-chips');
        if (chipContainer) {
            chipContainer.outerHTML = renderSearchCategoryChipsHtml(currentSearchCategory);
        }

        // 1. PLAYLISTS ONLY TAB
        if (currentSearchCategory === 'playlists') {
            if (playlists.length === 0) {
                container.innerHTML = '<div style="color: var(--text-muted); padding: 40px; text-align: center;">No playlists found for this query.</div>';
                return;
            }
            container.innerHTML = `
                <div class="search-playlists-grid">
                    ${playlists.map(pl => {
                        const plTitle = escapeHtml(decodeHtmlEntities(pl.title || 'Playlist'));
                        const plSub = escapeHtml(decodeHtmlEntities(pl.subtitle || 'Playlist • Curated'));
                        const plArt = escapeHtml(sanitizeUrl(pl.artwork, 'icon-512.png'));
                        return `
                        <div class="search-playlist-card" data-playlist-id="${escapeHtml(String(pl.id || ''))}">
                            <img class="search-playlist-art" src="${plArt}" alt="${plTitle}" loading="lazy" data-fallback-src="icon-512.png">
                            <div class="search-playlist-title">${plTitle}</div>
                            <div class="search-playlist-sub">${plSub}</div>
                        </div>
                    `;
                    }).join('')}
                </div>
            `;
            container.querySelectorAll('.search-playlist-card').forEach(card => {
                card.addEventListener('click', () => {
                    const plId = card.getAttribute('data-playlist-id');
                    const pl = playlists.find(p => String(p.id) === String(plId));
                    if (pl) openAndPlayPlaylist(pl, false);
                });
            });
            return;
        }

        // 2. SONGS ONLY TAB
        if (currentSearchCategory === 'songs') {
            if (!Array.isArray(songs) || songs.length === 0) {
                currentViewRenderedTracks = [];
                updateBulkPlaylistBar();
                container.innerHTML = '<div style="color: var(--text-muted); padding: 40px; text-align: center;">No songs found for this query.</div>';
                return;
            }
            container.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; flex-wrap: wrap; gap: 10px;">
                    <span style="font-size: 15px; color: var(--text-secondary); font-weight: 600;">All Matching Songs (${songs.length})</span>
                    <div style="display: flex; gap: 8px;">
                        <button class="btn-chip primary" id="tabPlayAllSongsBtn" style="padding: 7px 18px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; border-radius: 20px; cursor: pointer;">
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                            Play All
                        </button>
                        <button class="btn-chip" id="tabShuffleSongsBtn" style="padding: 7px 14px; font-weight: 600; background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); border-radius: 20px; cursor: pointer;">
                            🔀 Shuffle
                        </button>
                    </div>
                </div>
                <div class="track-table">${renderTrackRowsHtml(songs)}</div>
            `;
            document.getElementById('tabPlayAllSongsBtn')?.addEventListener('click', () => playAllSongsList(songs, false));
            document.getElementById('tabShuffleSongsBtn')?.addEventListener('click', () => playAllSongsList(songs, true));
            bindTrackRowEvents(songs);
            return;
        }

        // 3. ALBUMS ONLY TAB
        if (currentSearchCategory === 'albums') {
            if (albums.length === 0) {
                container.innerHTML = '<div style="color: var(--text-muted); padding: 40px; text-align: center;">No albums found for this query.</div>';
                return;
            }
            container.innerHTML = `
                <div class="search-playlists-grid">
                    ${albums.map(alb => {
                        const albTitle = escapeHtml(decodeHtmlEntities(alb.title || 'Album'));
                        const albSub = escapeHtml(decodeHtmlEntities(alb.artist || 'Movie Soundtrack'));
                        const albArt = escapeHtml(sanitizeUrl(alb.artwork, 'icon-512.png'));
                        return `
                        <div class="search-playlist-card" data-album-id="${escapeHtml(String(alb.id || ''))}">
                            <img class="search-playlist-art" src="${albArt}" alt="${albTitle}" loading="lazy" data-fallback-src="icon-512.png">
                            <div class="search-playlist-title">${albTitle}</div>
                            <div class="search-playlist-sub">${albSub} • ${escapeHtml(String(alb.year || 'Album'))}</div>
                        </div>
                    `;
                    }).join('')}
                </div>
            `;
            container.querySelectorAll('.search-playlist-card').forEach(card => {
                card.addEventListener('click', () => {
                    const albId = card.getAttribute('data-album-id');
                    const alb = albums.find(a => a.id === albId);
                    if (alb) {
                        playAlbumOrderWise(alb, false);
                    }
                });
            });
            return;
        }

        // 4. ARTISTS ONLY TAB
        if (currentSearchCategory === 'artists') {
            if (!artists || artists.length === 0) {
                container.innerHTML = '<div style="color: var(--text-muted); padding: 40px; text-align: center;">No artist profiles found for this query.</div>';
                return;
            }
            container.innerHTML = `
                <div class="search-playlists-grid">
                    ${artists.map(art => {
                        const aName = art.name || art.title || 'Artist';
                        const artImg = escapeHtml(sanitizeUrl(art.artwork, 'icon-512.png'));
                        return `
                        <div class="search-playlist-card search-artist-card" data-artist-query="${escapeHtml(aName)}" style="align-items: center; text-align: center; cursor: pointer;">
                            <img class="search-playlist-art" src="${artImg}" style="border-radius: 50%; max-width: 140px;" alt="${escapeHtml(aName)}" data-fallback-src="icon-512.png">
                            <div class="search-playlist-title">${escapeHtml(aName)}</div>
                            <div class="search-playlist-sub">${escapeHtml(art.role || 'Artist')} • Studio Creator</div>
                        </div>
                    `;
                    }).join('')}
                </div>
            `;
            container.querySelectorAll('.search-artist-card').forEach(card => {
                card.addEventListener('click', () => {
                    const qName = card.getAttribute('data-artist-query');
                    if (qName) renderView('artist-detail', qName);
                });
            });
            return;
        }

        // 5. PODCASTS & SHOWS TAB
        if (currentSearchCategory === 'podcasts') {
            renderView('podcasts');
            const podInput = document.getElementById('podcastSearchInput');
            if (podInput) {
                podInput.value = query;
                podInput.dispatchEvent(new Event('input'));
            }
            return;
        }

        // 6. "ALL" TAB (SPOTIFY-GRADE RELEVANCE ENGINE)
        let html = '';

        // Select the most relevant Top Result item (Spotify-Grade)
        const qTokens = (query || '').toLowerCase().split(/\s+/).filter(Boolean);
        const queryLower = (query || '').toLowerCase().trim();
        let topResultType = null;
        let topResultItem = null;

        const serverTop = currentSearchPayload.topResult;
        const plMatch = playlists[0] && qTokens.some(tok => playlists[0].title.toLowerCase().includes(tok));
        const albMatch = albums[0] && qTokens.some(tok => albums[0].title.toLowerCase().includes(tok));
        const songMatch = songs[0] && qTokens.some(tok => songs[0].title.toLowerCase().includes(tok) || songs[0].artist.toLowerCase().includes(tok));

        if (serverTop && (serverTop.type === 'song' || serverTop.title)) {
            topResultType = serverTop.type || 'song';
            topResultItem = serverTop;
        } else if (songMatch || songs[0]) {
            topResultType = 'song';
            topResultItem = songs[0];
        } else if (albMatch && (queryLower.includes('album') || queryLower.includes('soundtrack') || queryLower.includes('ost'))) {
            topResultType = 'album';
            topResultItem = albums[0];
        } else if (plMatch && (queryLower.includes('gana') || queryLower.includes('playlist') || queryLower.includes('hits') || queryLower.includes('mix'))) {
            topResultType = 'playlist';
            topResultItem = playlists[0];
        } else if (albums[0]) {
            topResultType = 'album';
            topResultItem = albums[0];
        } else if (playlists[0]) {
            topResultType = 'playlist';
            topResultItem = playlists[0];
        }

        // SPOTIFY-GRADE 2-COLUMN TOP SECTION: Top Result on Left, Top 4 Songs on Right!
        if (topResultType && topResultItem) {
            const isSong = topResultType === 'song';
            const isAlbum = topResultType === 'album';
            const isArtist = topResultType === 'artist';
            const isPlaylist = topResultType === 'playlist';

            const itemTitle = escapeHtml(decodeHtmlEntities(topResultItem.title || topResultItem.name || 'Track'));
            const itemArt = topResultItem.artwork || topResultItem.image || 'icon-512.png';
            const rawSub = isSong
                ? `${decodeHtmlEntities(topResultItem.artist || 'Featured Artist')} • ${decodeHtmlEntities(topResultItem.album || 'Single')}`
                : isArtist
                ? `${decodeHtmlEntities(topResultItem.role || 'Artist')} • Studio Verified`
                : isAlbum
                ? `${decodeHtmlEntities(topResultItem.artist || 'Soundtrack')} • ${topResultItem.year || 'Album'}`
                : `${decodeHtmlEntities(topResultItem.creator || 'Curated Collection')} • ${topResultItem.songCount ? topResultItem.songCount + ' Tracks' : 'Curated Playlist'}`;
            const itemSub = escapeHtml(rawSub);
            const badgeLabel = isSong ? 'Song' : isArtist ? 'Artist' : isAlbum ? 'Album' : 'Playlist';
            const safeTopArt = escapeHtml(sanitizeUrl(itemArt, 'icon-512.png'));

            const topSongs = (topResultType === 'song' && songs.length > 1) ? songs.filter(s => String(s.id) !== String(topResultItem.id)).slice(0, 4) : songs.slice(0, 4);

            html += `
                <div class="spotify-search-top-grid">
                    <!-- Left Column: Top result -->
                    <div class="spotify-top-result-col">
                        <h2 class="spotify-section-heading">Top result</h2>
                        <div class="spotify-top-result-card" id="topResultCard" data-song-id="${isSong ? escapeHtml(String(topResultItem.id || '')) : ''}">
                            <img class="spotify-top-result-art" src="${safeTopArt}" alt="${itemTitle}" data-fallback-src="icon-512.png">
                            <div class="spotify-top-result-title">${itemTitle}</div>
                            <div class="spotify-top-result-meta">
                                <span class="spotify-type-badge">${badgeLabel}</span>
                                <span class="spotify-meta-sub">${itemSub}</span>
                            </div>
                            <div style="position: absolute; right: 20px; bottom: 20px; display: flex; align-items: center; gap: 8px; z-index: 5;">
                                ${isSong ? `
                                    <button class="action-icon-btn" id="shareTopResultBtn" title="Share Song" aria-label="Share Song" style="background: rgba(0,0,0,0.5); width: 38px; height: 38px; border-radius: 50%; color: #fff;">
                                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                            <circle cx="18" cy="5" r="3"></circle>
                                            <circle cx="6" cy="12" r="3"></circle>
                                            <circle cx="18" cy="19" r="3"></circle>
                                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                                        </svg>
                                    </button>
                                ` : ''}
                                <button class="spotify-top-result-play" id="playTopResultBtn" data-song-id="${isSong ? escapeHtml(String(topResultItem.id || '')) : ''}" title="Play Now">
                                    <svg viewBox="0 0 24 24" width="22" height="22" fill="#000"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                                </button>
                            </div>
                        </div>
                    </div>

                    <!-- Right Column: Songs -->
                    ${topSongs.length > 0 ? `
                        <div class="spotify-top-songs-col">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
                                <h2 class="spotify-section-heading" style="margin: 0;">Songs</h2>
                                <button class="btn-chip" id="seeAllSongsHeaderBtn" style="font-size: 12px; padding: 4px 12px; background: transparent; border: none; color: #b3b3b3; font-weight: 700; cursor: pointer;">See all</button>
                            </div>
                            <div class="spotify-top-songs-list">
                                ${topSongs.map(s => {
                                    const sTitle = escapeHtml(decodeHtmlEntities(s.title || 'Song'));
                                    const sArtist = escapeHtml(decodeHtmlEntities(s.artist || 'Featured Artist'));
                                    const sArt = escapeHtml(sanitizeUrl(s.artwork, 'icon-512.png'));
                                    return `
                                    <div class="spotify-song-row" data-song-id="${escapeHtml(String(s.id || ''))}">
                                        <div class="spotify-song-thumb-wrap">
                                            <img class="spotify-song-thumb" src="${sArt}" alt="${sTitle}" loading="lazy" data-fallback-src="icon-512.png">
                                            <div class="spotify-song-play-icon">
                                                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                                            </div>
                                        </div>
                                        <div class="spotify-song-info">
                                            <div class="spotify-song-name">${sTitle}</div>
                                            <div class="spotify-song-artist">${sArtist}</div>
                                        </div>
                                        <button class="action-icon-btn spotify-song-share-btn" data-action="share" title="Share Song" aria-label="Share Song" style="margin-right: 8px;">
                                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                                <circle cx="18" cy="5" r="3"></circle>
                                                <circle cx="6" cy="12" r="3"></circle>
                                                <circle cx="18" cy="19" r="3"></circle>
                                                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                                                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                                            </svg>
                                        </button>
                                        <div class="spotify-song-duration">${formatTime(s.duration || 210)}</div>
                                    </div>
                                `;
                                }).join('')}
                            </div>
                        </div>
                    ` : ''}
                </div>
            `;
        }

        // Playlists Rows / Section
        if (playlists.length > 0) {
            html += `
                <div style="margin-bottom: 28px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <h3 style="font-size: 18px; font-weight: 800; color: #fff; margin: 0;">Playlists & Collections</h3>
                        <button class="btn-chip" id="seeAllPlaylistsBtn" style="font-size: 12px; padding: 4px 12px;">See all</button>
                    </div>
                    <div class="search-playlists-grid" style="grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));">
                        ${playlists.slice(0, 6).map(pl => {
                            const plTitle = escapeHtml(decodeHtmlEntities(pl.title || 'Playlist'));
                            const plSub = escapeHtml(decodeHtmlEntities(pl.subtitle || 'Playlist • Curated'));
                            const plArt = escapeHtml(sanitizeUrl(pl.artwork, 'icon-512.png'));
                            return `
                            <div class="search-playlist-card" data-playlist-id="${escapeHtml(String(pl.id || ''))}">
                                <img class="search-playlist-art" src="${plArt}" alt="${plTitle}" loading="lazy" data-fallback-src="icon-512.png">
                                <div class="search-playlist-title">${plTitle}</div>
                                <div class="search-playlist-sub">${plSub}</div>
                            </div>
                        `;
                        }).join('')}
                    </div>
                </div>
            `;
        }

        // Album Soundtrack Showcase
        let topAlbum = null;
        const topSong = songs[0];
        if (albums.length > 0) {
            const alb = albums[0];
            const is8DOrRemix = /8D|remix|lofi|tribute/i.test(alb.title || '');
            const albScore = alb.score !== undefined ? alb.score : 0;
            const albArtistNorm = (alb.artist || '').toLowerCase();
            const topSongArtistNorm = (topSong?.artist || '').toLowerCase();
            const matchesArtist = topSong && albArtistNorm && (
                albArtistNorm.includes(topSongArtistNorm) || topSongArtistNorm.includes(albArtistNorm)
            );
            if (!is8DOrRemix && (albScore >= 70 || matchesArtist)) {
                topAlbum = alb;
            }
        }
        if (!topAlbum && topSong && topSong.album && !topSong.album.toLowerCase().includes('single') && !topSong.album.toLowerCase().includes('unknown')) {
            topAlbum = {
                title: topSong.album,
                artist: topSong.artist,
                year: topSong.year || '',
                artwork: topSong.artwork || topSong.image || 'icon-512.png',
                tracks: [topSong]
            };
        }
        if (topAlbum) {
            const topAlbTitle = escapeHtml(decodeHtmlEntities(topAlbum.title || 'Album'));
            const topAlbArtist = escapeHtml(decodeHtmlEntities(topAlbum.artist || 'Soundtrack'));
            const topAlbArt = escapeHtml(sanitizeUrl(topAlbum.artwork, 'icon-512.png'));
            html += `
                <div style="margin-bottom: 24px;">
                    <h3 style="font-size: 18px; font-weight: 800; color: #fff; margin-bottom: 12px;">Album Soundtrack</h3>
                    <div class="album-showcase-card">
                        <div class="album-showcase-header">
                            <img class="album-showcase-art" src="${topAlbArt}" alt="${topAlbTitle}" data-fallback-src="icon-512.png">
                            <div class="album-showcase-meta">
                                <span class="album-badge">🎬 MOVIE / ALBUM SOUNDTRACK</span>
                                <h2 class="album-showcase-title">${topAlbTitle}</h2>
                                <div class="album-showcase-info">${topAlbArtist} • ${escapeHtml(String(topAlbum.year || ''))} • 320 kbps AAC</div>
                                <div class="album-showcase-actions" style="margin-top: 14px; display: flex; gap: 10px; flex-wrap: wrap;">
                                    <button class="btn-chip primary" id="playAllAlbumBtn" style="padding: 10px 22px; font-weight: 700; display: inline-flex; align-items: center; gap: 8px; border-radius: 20px; cursor: pointer;">
                                        <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                                        Play All Album Songs
                                    </button>
                                    <button class="btn-chip" id="addAllAlbumQueueBtn" style="padding: 10px 18px; font-weight: 600; background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); border-radius: 20px; cursor: pointer;">
                                        ⊕ Add All to Queue
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }

        // Songs Section (with Play All & Shuffle Buttons!)
        if (songs.length > 0) {
            html += `
                <div id="allSongsSection" style="margin-bottom: 24px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
                        <h3 style="font-size: 18px; font-weight: 800; color: #fff; margin: 0;">Songs (${songs.length})</h3>
                        <div style="display: flex; gap: 8px;">
                            <button class="btn-chip primary" id="playAllSearchSongsBtn" style="padding: 7px 18px; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; border-radius: 20px; cursor: pointer;">
                                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/></svg>
                                Play All
                            </button>
                            <button class="btn-chip" id="shuffleAllSearchSongsBtn" style="padding: 7px 14px; font-weight: 600; background: rgba(255,255,255,0.1); color: #fff; border: 1px solid rgba(255,255,255,0.2); border-radius: 20px; cursor: pointer;">
                                🔀 Shuffle
                            </button>
                        </div>
                    </div>
                    <div class="track-table">${renderTrackRowsHtml(songs)}</div>
                </div>
            `;
        }

        container.innerHTML = html;

        // Bind Top Result click
        if (topResultItem) {
            const handleTopPlay = () => {
                if (topResultType === 'song') {
                    handleSongPlayPauseToggle(topResultItem, songs, 0);
                } else if (topResultType === 'artist') {
                    renderView('artist-detail', topResultItem.name || topResultItem.title || topResultItem.id);
                } else if (topResultType === 'playlist') {
                    openAndPlayPlaylist(topResultItem, true);
                } else if (topResultType === 'album') {
                    playAlbumOrderWise(topResultItem, false);
                }
            };

            document.getElementById('topResultCard')?.addEventListener('click', (e) => {
                if (e.target.closest('#playTopResultBtn')) return;
                if (topResultType === 'playlist') {
                    openAndPlayPlaylist(topResultItem, false);
                } else {
                    handleTopPlay();
                }
            });

            document.getElementById('playTopResultBtn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                handleTopPlay();
            });

            document.getElementById('shareTopResultBtn')?.addEventListener('click', (e) => {
                e.stopPropagation();
                shareTrack(topResultItem);
            });
        }

        // Bind Spotify Top Songs Row clicks
        container.querySelectorAll('.spotify-song-row').forEach(row => {
            row.addEventListener('click', (e) => {
                if (e.target.closest('[data-action="share"]')) {
                    e.stopPropagation();
                    const sId = row.getAttribute('data-song-id');
                    const song = songs.find(s => String(s.id) === String(sId));
                    if (song) shareTrack(song);
                    return;
                }
                const sId = row.getAttribute('data-song-id');
                const song = songs.find(s => String(s.id) === String(sId));
                if (song) {
                    const idx = songs.findIndex(s => String(s.id) === String(sId));
                    handleSongPlayPauseToggle(song, songs, idx);
                }
            });
        });

        document.getElementById('seeAllSongsHeaderBtn')?.addEventListener('click', () => {
            document.getElementById('allSongsSection')?.scrollIntoView({ behavior: 'smooth' });
        });

        // Bind Playlists cards
        container.querySelectorAll('.search-playlist-card').forEach(card => {
            card.addEventListener('click', () => {
                const plId = card.getAttribute('data-playlist-id');
                const pl = playlists.find(p => p.id === plId);
                if (pl) openAndPlayPlaylist(pl, false);
            });
        });

        // Bind "See all" playlists button
        document.getElementById('seeAllPlaylistsBtn')?.addEventListener('click', () => {
            currentSearchCategory = 'playlists';
            renderCurrentSearchTab();
        });

        // Bind Album Showcase Actions
        if (albums.length > 0) {
            const alb = albums[0];

            document.getElementById('playAllAlbumBtn')?.addEventListener('click', () => {
                playAlbumOrderWise(alb, false);
            });

            document.getElementById('addAllAlbumQueueBtn')?.addEventListener('click', () => {
                addAlbumToQueueOrderWise(alb);
            });
        }

        // Bind Songs Section Play All & Shuffle
        document.getElementById('playAllSearchSongsBtn')?.addEventListener('click', () => {
            playAllSongsList(songs, false);
        });
        document.getElementById('shuffleAllSearchSongsBtn')?.addEventListener('click', () => {
            playAllSongsList(songs, true);
        });

        // Bind Individual Track Rows
        bindTrackRowEvents(songs);
    }

    // Bind Category Chips Global Click Handler
    document.addEventListener('click', (e) => {
        const chip = e.target.closest('.search-chip');
        if (chip) {
            const cat = chip.getAttribute('data-search-filter');
            if (cat) {
                currentSearchCategory = cat;
                renderCurrentSearchTab();
            }
        }
    });

    // Search Input Debounce & Keyboard Typeahead Navigation
    let typeaheadDebounce = null;
    let liveSearchDebounce = null;
    let typeaheadAbortCtrl = null;

    const triggerSearchSuggestions = () => {
        try {
            const query = globalSearchInput.value.trim();
        const local = generateTypeaheadSuggestions(query);
        renderTypeaheadDropdown(local, query);
        updateDropdownPosition();

        if (!query) return;

        clearTimeout(typeaheadDebounce);
        if (typeaheadAbortCtrl) {
            try { typeaheadAbortCtrl.abort(); } catch (e) {}
        }
        typeaheadAbortCtrl = new AbortController();
        const currentSignal = typeaheadAbortCtrl.signal;

        typeaheadDebounce = setTimeout(async () => {
            try {
                const res = await fetch(`${API_PREFIX}/api/suggest?q=${encodeURIComponent(query)}`, { signal: currentSignal });
                if (!res.ok) return;
                const sData = await res.json();
                if (globalSearchInput.value.trim().toLowerCase() !== query.toLowerCase()) return;

                if (sData?.suggestions?.length > 0) {
                    local.queries = sData.suggestions.slice(0, 5);
                }
                const rawTracks = sData?.tracks || [];
                if (rawTracks.length > 0) {
                    const liveTracks = rawTracks.slice(0, 8).map(r => ({
                        id: String(r.id || ('online_' + Math.random().toString(36).slice(2, 11))),
                        title: decodeHtmlEntities(r.title || r.name || 'Unknown Track'),
                        artist: decodeHtmlEntities(r.artist || r.singers || r.subtitle || 'Featured Artist'),
                        album: decodeHtmlEntities(r.album || 'Single'),
                        duration: parseDurationToSeconds(r.duration),
                        artwork: r.artwork || r.image || 'icon-512.png',
                        source: r.source || 'JioSaavn',
                        quality: r.audioQuality || r.quality || '',
                        audioQuality: r.audioQuality || r.quality || 'AAC Stream',
                        streamUrl: r.streamUrl || r.url || ''
                    }));
                    const mergedSuggestions = mergeTypeaheadTrackSuggestions(liveTracks, local.tracks, query, 8);
                    local.tracks = mergedSuggestions;
                    mergedSuggestions.forEach(t => {
                        if (t && t.id) window.TypeaheadTrackMap.set(String(t.id), t);
                    });
                }
                const rawPlaylists = sData?.playlists || [];
                if (rawPlaylists.length > 0) {
                    local.playlists = rawPlaylists.slice(0, 2).map(p => ({
                        ...p,
                        title: decodeHtmlEntities(p.title || p.name || 'Playlist'),
                        subtitle: decodeHtmlEntities(p.subtitle || '')
                    }));
                    local.playlists.forEach(p => window.TypeaheadPlaylistMap.set(p.id, p));
                }

                renderTypeaheadDropdown(local, query);
            } catch (err) {
                if (err.name !== 'AbortError') {
                    console.warn('[Typeahead Fetch Error]:', err);
                }
            }
        }, 80);
        } catch (e) {
            console.warn('[triggerSearchSuggestions error]:', e);
        }
    };

    let _dropdownPosRaf = null;
    function scheduleDropdownPositionUpdate() {
        if (!searchTypeaheadDropdown || searchTypeaheadDropdown.style.display === 'none') return;
        if (_dropdownPosRaf) return;
        _dropdownPosRaf = requestAnimationFrame(() => {
            _dropdownPosRaf = null;
            updateDropdownPosition();
        });
    }

    globalSearchInput.addEventListener('focus', () => {
        triggerSearchSuggestions();
        scheduleDropdownPositionUpdate();
    });
    globalSearchInput.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerSearchSuggestions();
        scheduleDropdownPositionUpdate();
    });
    window.addEventListener('resize', scheduleDropdownPositionUpdate);
    window.addEventListener('scroll', scheduleDropdownPositionUpdate, { passive: true, capture: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', scheduleDropdownPositionUpdate);
        window.visualViewport.addEventListener('scroll', scheduleDropdownPositionUpdate);
    }

    globalSearchInput.addEventListener('input', () => {
        const query = globalSearchInput.value.trim();
        if (searchClearBtn) {
            searchClearBtn.style.display = query ? 'flex' : 'none';
        }

        if (!query) {
            clearTimeout(typeaheadDebounce);
            clearTimeout(liveSearchDebounce);
            hideTypeahead();
            if (currentView === 'search') {
                renderView(previousViewBeforeSearch || 'home');
            }
            return;
        }

        // 1. Instant 0ms typeahead suggestions dropdown & parallel async fetch
        triggerSearchSuggestions();

        // 2. Smooth live search execution in background (500ms debounce)
        clearTimeout(liveSearchDebounce);
        liveSearchDebounce = setTimeout(() => {
            const currentQ = globalSearchInput.value.trim();
            if (currentQ) {
                if (currentView !== 'search') {
                    previousViewBeforeSearch = currentView;
                    currentView = 'search';
                    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
                }
                executeLiveSearch(currentQ);
            }
        }, 500);
    });

    globalSearchInput.addEventListener('keydown', (e) => {
        const items = typeaheadSuggestions ? typeaheadSuggestions.querySelectorAll('.typeahead-item') : [];
        const isDropdownVisible = searchTypeaheadDropdown && searchTypeaheadDropdown.style.display !== 'none';

        if (!isDropdownVisible || items.length === 0) {
            if (e.key === 'Enter') {
                e.preventDefault();
                hideTypeahead();
                executeLiveSearch(globalSearchInput.value.trim());
            }
            return;
        }

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            focusedDropdownIndex = (focusedDropdownIndex + 1) % items.length;
            updateFocusedItem(items);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            focusedDropdownIndex = (focusedDropdownIndex - 1 + items.length) % items.length;
            updateFocusedItem(items);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (focusedDropdownIndex >= 0 && items[focusedDropdownIndex]) {
                items[focusedDropdownIndex].click();
            } else {
                hideTypeahead();
                executeLiveSearch(globalSearchInput.value.trim());
            }
        } else if (e.key === 'Escape') {
            hideTypeahead();
        }
    });

    searchClearBtn?.addEventListener('click', () => {
        globalSearchInput.value = '';
        searchClearBtn.style.display = 'none';
        hideTypeahead();
        if (currentView === 'search') {
            renderView(previousViewBeforeSearch || 'home');
        }
    });


    // Close typeahead when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.search-box') && !e.target.closest('#searchTypeaheadDropdown')) {
            hideTypeahead();
        }
    });


    // ================= SPOTIFY-GRADE SIDE PANEL & QUEUE MANAGER =================
    let _sideQueueDirty = false;
    let _lastSideQueueKey = '';
    let _pendingSidePanelTrack = null;

    function isSidePanelVisible() {
        if (!sidePanel || sidePanel.classList.contains('collapsed')) return false;
        if (window.matchMedia('(max-width: 768px)').matches) {
            return sidePanel.classList.contains('mobile-open');
        }
        return true;
    }

    function switchSidePanelTab(tabName) {
        if (tabName === 'nowplaying') {
            sideTabNowPlaying?.classList.add('active');
            sideTabQueue?.classList.remove('active');
            if (sideBodyNowPlaying) {
                sideBodyNowPlaying.classList.add('active');
                sideBodyNowPlaying.style.display = 'flex';
            }
            if (sideBodyQueue) {
                sideBodyQueue.classList.remove('active');
                sideBodyQueue.style.display = 'none';
            }
            if (_pendingSidePanelTrack) {
                const t = _pendingSidePanelTrack;
                _pendingSidePanelTrack = null;
                updateSidePanel(t);
            }
        } else {
            sideTabQueue?.classList.add('active');
            sideTabNowPlaying?.classList.remove('active');
            if (sideBodyNowPlaying) {
                sideBodyNowPlaying.classList.remove('active');
                sideBodyNowPlaying.style.display = 'none';
            }
            if (sideBodyQueue) {
                sideBodyQueue.classList.add('active');
                sideBodyQueue.style.display = 'flex';
            }
            renderSideQueueContent(_sideQueueDirty);
        }
    }

    sideTabNowPlaying?.addEventListener('click', () => switchSidePanelTab('nowplaying'));
    sideTabQueue?.addEventListener('click', () => switchSidePanelTab('queue'));

    function openSidePanel(preferredTab = 'nowplaying') {
        if (sidePanel) {
            sidePanel.classList.remove('collapsed');
            if (window.matchMedia('(max-width: 768px)').matches) sidePanel.classList.add('mobile-open');
            if (_pendingSidePanelTrack) {
                const t = _pendingSidePanelTrack;
                _pendingSidePanelTrack = null;
                updateSidePanel(t);
            }
            switchSidePanelTab(preferredTab);
            // The panel may have been rendered while hidden during startup. Refresh
            // from the player's authoritative state after making it visible so the
            // first paint cannot be left with a stale/partial Now Playing body.
            if (preferredTab === 'nowplaying') updateSidePanel(AudioPlayer.getCurrentTrack() || AudioPlayer.queue?.[AudioPlayer.currentIndex || 0]);
            localStorage.setItem('side_panel_state', 'open');
        }
    }

    function closeSidePanel() {
        if (sidePanel) {
            sidePanel.classList.add('collapsed');
            sidePanel.classList.remove('mobile-open');
            localStorage.setItem('side_panel_state', 'closed');
        }
    }

    function toggleSidePanel(preferredTab = 'nowplaying') {
        if (sidePanel) {
            const isMobile = window.matchMedia('(max-width: 768px)').matches;
            const isHidden = sidePanel.classList.contains('collapsed') || (isMobile && !sidePanel.classList.contains('mobile-open'));
            if (isHidden) {
                openSidePanel(preferredTab);
            } else {
                const isCurrentTab = (preferredTab === 'queue' && sideTabQueue?.classList.contains('active')) ||
                                     (preferredTab === 'nowplaying' && sideTabNowPlaying?.classList.contains('active'));
                if (!isCurrentTab) {
                    switchSidePanelTab(preferredTab);
                } else {
                    closeSidePanel();
                }
            }
        }
    }

    closeSidePanelBtn?.addEventListener('click', closeSidePanel);
    openQueueBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        toggleSidePanel('queue');
    });

    // Miniplayer button click handled exclusively in miniplayer.js to avoid duplicate toggles

    // Side space utilization on desktop (Screenshot 1 & 3):
    // Dock side panel open by default on desktop displays (>= 1200px) unless user explicitly closed it
    const savedSideState = localStorage.getItem('side_panel_state');
    if (window.innerWidth >= 1200) {
        if (savedSideState !== 'closed') {
            sidePanel?.classList.remove('collapsed');
            switchSidePanelTab('nowplaying');
        } else {
            sidePanel?.classList.add('collapsed');
        }
    } else {
        sidePanel?.classList.add('collapsed');
        sidePanel?.classList.remove('mobile-open');
    }

    playerArt?.parentElement?.addEventListener('click', (e) => {
        if (window.innerWidth <= 768) return;
        e.stopPropagation();
        toggleSidePanel('nowplaying');
    });
    playerTitle?.addEventListener('click', (e) => {
        if (window.innerWidth <= 768) return;
        e.stopPropagation();
        toggleSidePanel('nowplaying');
    });

    function renderSideQueueContent(forceRender = false) {
        if (!sideBodyQueue) return;
        if (!forceRender && (!isSidePanelVisible() || !sideTabQueue?.classList.contains('active'))) {
            _sideQueueDirty = true;
            return;
        }
        const current = AudioPlayer.getCurrentTrack();
        const queue = AudioPlayer.queue || [];
        const currentIdx = AudioPlayer.currentIndex || 0;
        const upcoming = queue.slice(currentIdx + 1);
        const sideQueueCount = document.getElementById('sideQueueCount');
        if (sideQueueCount) sideQueueCount.textContent = String(upcoming.length);
        const queueKey = `${String(current?.id || current?.title || '')}|${currentIdx}|${upcoming.map(t => String(t?.id || t?.title || '')).join(',')}`;
        if (!forceRender && !_sideQueueDirty && queueKey === _lastSideQueueKey && sideBodyQueue.childElementCount > 0) {
            return;
        }
        _sideQueueDirty = false;
        _lastSideQueueKey = queueKey;
        const prevScrollTop = sideBodyQueue.scrollTop;

        let html = `
            <div class="side-queue-header">
                <span class="side-queue-heading">Now Playing</span>
            </div>
        `;

        if (current) {
            const art = sanitizeUrl(current.artwork || current.image || 'assets/omonk_logo.jpg', 'assets/omonk_logo.jpg');
            const curTitle = escapeHtml(decodeHtmlEntities(current.title || 'Track'));
            const curArtist = escapeHtml(decodeHtmlEntities(current.artist || 'Featured Artist'));
            html += `
                <div class="side-queue-item active" style="margin-bottom: 18px;">
                    <img class="side-queue-art" src="${escapeHtml(art)}" alt="${curTitle}" data-fallback-src="assets/omonk_logo.jpg">
                    <div class="side-queue-details">
                        <div class="side-queue-title">${curTitle}</div>
                        <div class="side-queue-sub">${curArtist}</div>
                    </div>
                    <div class="playing-bars" style="margin-right: 6px; flex-shrink: 0;">
                        <span class="playing-bar"></span>
                        <span class="playing-bar"></span>
                        <span class="playing-bar"></span>
                    </div>
                </div>
            `;
        } else {
            html += `<div style="font-size: 13px; color: var(--text-muted); margin-bottom: 16px;">No track currently playing.</div>`;
        }

        html += `
            <div class="side-queue-header">
                <span class="side-queue-heading">Next In Queue (${upcoming.length})</span>
                <div style="display: flex; gap: 6px;">
                    ${upcoming.length > 1 ? `<button class="side-queue-clear-btn" id="sideShuffleQueueBtn" title="Shuffle Upcoming">🔀 Shuffle</button>` : ''}
                    ${upcoming.length > 0 ? `<button class="side-queue-clear-btn" id="sideClearQueueBtn">Clear</button>` : ''}
                </div>
            </div>
            <div class="side-queue-list">
        `;

        if (upcoming.length === 0) {
            const isPod = current && typeof AudioPlayer.isPodcastTrack === 'function' && AudioPlayer.isPodcastTrack(current);
            const curName = current ? escapeHtml(decodeHtmlEntities(current.title || 'song')) : 'song';
            if (isPod) {
                html += `<div style="font-size: 13px; color: var(--text-muted); padding: 24px 0; text-align: center;">Podcast playback • No upcoming episodes in queue</div>`;
            } else if (AudioPlayer.isSequentialContext) {
                html += `<div style="font-size: 13px; color: var(--text-muted); padding: 24px 0; text-align: center;">End of playlist / album queue</div>`;
            } else {
                html += `<div style="font-size: 13px; color: var(--text-muted); padding: 24px 0; text-align: center;">Curating Vibe Radio matches...<br><span style="font-size: 12px; opacity: 0.7;">Matching energy & mood for ${curName}</span></div>`;
            }
        } else {
            upcoming.forEach((t, i) => {
                const globalIdx = currentIdx + 1 + i;
                const art = sanitizeUrl(t.artwork || t.image || 'assets/omonk_logo.jpg', 'assets/omonk_logo.jpg');
                const tTitle = escapeHtml(decodeHtmlEntities(t.title || 'Track'));
                const tArtist = escapeHtml(decodeHtmlEntities(t.artist || 'Featured Artist'));
                const vibeWhyHtml = (!AudioPlayer.isSequentialContext && t._vibeWhy)
                    ? `<div style="font-size: 10.5px; color: var(--accent-green, #1ed760); opacity: 0.9; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">✨ ${escapeHtml(decodeHtmlEntities(t._vibeWhy))}</div>`
                    : '';
                html += `
                    <div class="side-queue-item" data-queue-idx="${globalIdx}">
                        <img class="side-queue-art" src="${escapeHtml(art)}" alt="${tTitle}" data-fallback-src="assets/omonk_logo.jpg">
                        <div class="side-queue-details">
                            <div class="side-queue-title">${tTitle}</div>
                            <div class="side-queue-sub">${tArtist}</div>
                            ${vibeWhyHtml}
                        </div>
                        <button class="side-queue-remove-btn" data-remove-queue="${globalIdx}" title="Remove track from queue">✕</button>
                    </div>
                `;
            });
        }

        html += `</div>`;
        sideBodyQueue.innerHTML = html;
        if (prevScrollTop > 0) sideBodyQueue.scrollTop = prevScrollTop;

        // Jump to track in queue
        sideBodyQueue.querySelectorAll('.side-queue-item[data-queue-idx]').forEach(item => {
            item.addEventListener('click', (e) => {
                if (e.target.closest('.side-queue-remove-btn')) return;
                const idx = parseInt(item.getAttribute('data-queue-idx'), 10);
                if (queue[idx]) {
                    AudioPlayer.playTrack(queue[idx], queue, idx, AudioPlayer.isSequentialContext);
                }
            });
        });

        // Remove from queue
        sideBodyQueue.querySelectorAll('.side-queue-remove-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.getAttribute('data-remove-queue'), 10);
                if (idx > AudioPlayer.currentIndex && idx < AudioPlayer.queue.length) {
                    AudioPlayer.removeFromQueue(idx);
                    showToast('Removed from queue', '🗑️');
                }
            });
        });

        // Shuffle Queue
        document.getElementById('sideShuffleQueueBtn')?.addEventListener('click', () => {
            const currentIdx = Math.max(0, AudioPlayer.currentIndex || 0);
            const up = AudioPlayer.queue.slice(currentIdx + 1);
            for (let i = up.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [up[i], up[j]] = [up[j], up[i]];
            }
            AudioPlayer.userQueue = [];
            AudioPlayer.queue = [...AudioPlayer.queue.slice(0, currentIdx + 1), ...up];
            renderSideQueueContent();
            showToast('Upcoming queue shuffled', '🔀');
        });

        // Clear Queue
        document.getElementById('sideClearQueueBtn')?.addEventListener('click', () => {
            AudioPlayer.userQueue = [];
            AudioPlayer.queue = AudioPlayer.queue.slice(0, Math.max(0, AudioPlayer.currentIndex + 1));
            renderSideQueueContent();
            showToast('Upcoming queue cleared', '🧹');
        });
    }
    window.renderSideQueueContent = renderSideQueueContent;
    function getArtistMetadata(artistName = '') {
        const nameLower = (artistName || '').toLowerCase();
        if (nameLower.includes('anirudh')) {
            return {
                name: 'Anirudh Ravichander',
                avatar: 'assets/artists/anirudh.jpg',
                listeners: '34,215,800',
                bio: 'Leading Indian rockstar composer & singer known for high-octane anthems, viral sensations, and path-breaking film scores.'
            };
        }
        if (nameLower.includes('rahman')) {
            return {
                name: 'A.R. Rahman',
                avatar: 'assets/artists/ar_rahman.jpg',
                listeners: '41,920,400',
                bio: 'Two-time Academy Award and two-time Grammy-winning maestro, revolutionizing Indian and world music with timeless compositions.'
            };
        }
        if (nameLower.includes('ilaiyaraaja') || nameLower.includes('ilayaraja')) {
            return {
                name: 'Ilaiyaraaja',
                avatar: 'assets/artists/dsp.jpg',
                listeners: '18,500,000',
                bio: 'The Isaignani maestro with over 7,000 symphonic compositions and five decades of legendary Indian cinema masterpieces.'
            };
        }
        if (nameLower.includes('yuvan')) {
            return {
                name: 'Yuvan Shankar Raja',
                avatar: 'assets/artists/yuvan.jpg',
                listeners: '19,800,000',
                bio: 'Youth icon and master of soulful melodies, acoustic indie pop, and iconic cinematic background scores.'
            };
        }
        if (nameLower.includes('harris')) {
            return {
                name: 'Harris Jayaraj',
                avatar: 'assets/artists/harris.jpg',
                listeners: '15,400,000',
                bio: 'Master of lush electronic synths, exotic acoustic arrangements, and romantic blockbusters.'
            };
        }
        if (nameLower.includes('sai abhyankkar') || nameLower.includes('abhyankkar')) {
            return {
                name: 'Sai Abhyankkar',
                avatar: 'assets/artists/sai_abhyankkar.jpg',
                listeners: '9,800,000',
                bio: 'Breakthrough pop sensation and producer behind global viral chartbusters "Katchi Sera" and "Aasa Kooda".'
            };
        }
        if (nameLower.includes('sushin')) {
            return {
                name: 'Sushin Shyam',
                avatar: 'assets/artists/sushin.jpg',
                listeners: '12,100,000',
                bio: 'Trailblazing indie composer defining modern Malayalam cinematic soundscapes and experimental beats.'
            };
        }
        if (nameLower.includes('devi sri prasad') || nameLower.includes('dsp')) {
            return {
                name: 'Devi Sri Prasad',
                avatar: 'assets/artists/dsp.jpg',
                listeners: '17,200,000',
                bio: 'Rockstar music director known for infectious dance beats, mass commercial hits, and pan-Indian anthems.'
            };
        }
        if (nameLower.includes('arijit')) {
            return {
                name: 'Arijit Singh',
                avatar: 'assets/artists/arijit.jpg',
                listeners: '44,600,000',
                bio: 'India’s most celebrated romantic voice, delivering soul-stirring ballads and chart-topping Bollywood hits.'
            };
        }
        if (nameLower.includes('diljit')) {
            return {
                name: 'Diljit Dosanjh',
                avatar: 'assets/artists/diljit.jpg',
                listeners: '22,400,000',
                bio: 'Global Punjabi music powerhouse, Coachella headliner, and iconic actor and performer.'
            };
        }
        if (nameLower.includes('taylor swift')) {
            return {
                name: 'Taylor Swift',
                avatar: 'assets/artists/taylor_swift.jpg',
                listeners: '88,500,000',
                bio: '14-time Grammy winner and one of the most culturally defining singer-songwriters in history.'
            };
        }
        if (nameLower.includes('weeknd')) {
            return {
                name: 'The Weeknd',
                avatar: 'assets/artists/the_weeknd.jpg',
                listeners: '105,200,000',
                bio: 'Visionary Canadian superstar bridging 80s synth-pop, alternative R&B, and global stadium anthems.'
            };
        }
        if (nameLower.includes('billie')) {
            return {
                name: 'Billie Eilish',
                avatar: 'assets/artists/billie.jpg',
                listeners: '72,800,000',
                bio: 'Multi-Grammy and Oscar-winning alternative pop innovator with ethereal vocals and minimalist production.'
            };
        }
        const primaryName = (artistName || 'Artist').split(/[,&]/)[0].trim();
        return {
            name: primaryName || 'Featured Artist',
            avatar: 'assets/omonk_logo.jpg',
            listeners: '14,800,000',
            bio: `${primaryName} is available through Omonk's high quality streaming catalog.`
        };
    }

    const _sideRecCache = new Map();
    const _sideRecInFlight = new Set();

    function _getSideRecCacheKey(track) {
        if (!track) return '';
        const vibe = window.VibeEngine?.detectVibeCategory ? window.VibeEngine.detectVibeCategory(track) : (track._vibeCategory || '');
        return `${String(track.id || '')}|${String(track.title || '').toLowerCase().trim()}|${vibe}`;
    }

    function _isSameOrPlayedSideTrack(baseTrack, cand, seenIds, seenTitles, historyList) {
        if (!cand || !cand.title) return true;
        if (typeof AudioPlayer.isPodcastTrack === 'function' && AudioPlayer.isPodcastTrack(cand)) return true;
        const cid = cand.id ? String(cand.id) : '';
        if (cid && seenIds.has(cid)) return true;

        const isReprise = (a, b) => {
            if (!a || !b) return false;
            if (window.VibeEngine?.isSameSongOrReprise) return window.VibeEngine.isSameSongOrReprise(a, b);
            const norm = s => String(s).toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[^a-z0-9]/g, '');
            const na = norm(a);
            const nb = norm(b);
            return Boolean(na && nb && na === nb);
        };

        if (baseTrack && isReprise(cand.title, baseTrack.title)) return true;
        for (const t of seenTitles) {
            if (isReprise(cand.title, t)) return true;
        }
        for (const h of historyList) {
            if (!h) continue;
            if (cid && h.id && String(h.id) === cid) return true;
            if (h.title && isReprise(cand.title, h.title)) return true;
        }
        return false;
    }

    function getFilteredSideRecommendations(baseTrack, upcoming = []) {
        if (!baseTrack) return [];
        const isPodcast = typeof AudioPlayer.isPodcastTrack === 'function' ? AudioPlayer.isPodcastTrack(baseTrack) : Boolean(baseTrack.isPodcast);
        if (isPodcast) return [];

        const cacheKey = _getSideRecCacheKey(baseTrack);
        const cached = _sideRecCache.get(cacheKey) || [];
        const pool = AudioPlayer.isSequentialContext ? [...cached] : [...(upcoming || []), ...cached];
        const historyList = Array.isArray(AudioPlayer.history) ? AudioPlayer.history : [];
        const recentMeta = (window.Recommender && typeof window.Recommender.getRecentMeta === 'function')
            ? window.Recommender.getRecentMeta()
            : [];
        const combinedHistory = [...historyList, ...recentMeta];

        const seenIds = new Set();
        if (baseTrack.id) seenIds.add(String(baseTrack.id));
        const seenTitles = [];
        const out = [];

        for (const cand of pool) {
            if (_isSameOrPlayedSideTrack(baseTrack, cand, seenIds, seenTitles, combinedHistory)) continue;
            if (window.VibeEngine?.isTrackCompatible && !window.VibeEngine.isTrackCompatible(baseTrack, cand)) continue;
            if (cand.id) seenIds.add(String(cand.id));
            seenTitles.push(cand.title);
            out.push(cand);
            if (out.length >= 5) break;
        }
        return out;
    }

    async function ensureSideRecommendationsForTrack(baseTrack) {
        if (!baseTrack || !window.VibeEngine || typeof window.VibeEngine.getVibeRadioQueue !== 'function') return;
        const isPodcast = typeof AudioPlayer.isPodcastTrack === 'function' ? AudioPlayer.isPodcastTrack(baseTrack) : Boolean(baseTrack.isPodcast);
        if (isPodcast) return;
        const cacheKey = _getSideRecCacheKey(baseTrack);
        if (!cacheKey || _sideRecInFlight.has(cacheKey)) return;

        const queue = AudioPlayer.queue || [];
        const currentIdx = AudioPlayer.currentIndex || 0;
        const upcoming = queue.slice(currentIdx + 1);
        if (getFilteredSideRecommendations(baseTrack, upcoming).length >= 5) return;

        _sideRecInFlight.add(cacheKey);
        try {
            const fetched = await window.VibeEngine.getVibeRadioQueue(baseTrack, 10, AudioPlayer.history || []);
            if (Array.isArray(fetched) && fetched.length > 0) {
                const updatedKey = _getSideRecCacheKey(baseTrack);
                const compatible = fetched.filter(c =>
                    c && c.title &&
                    (!window.VibeEngine?.isTrackCompatible || window.VibeEngine.isTrackCompatible(baseTrack, c))
                );
                _sideRecCache.set(cacheKey, compatible);
                if (updatedKey && updatedKey !== cacheKey) {
                    _sideRecCache.set(updatedKey, compatible);
                }
                const active = AudioPlayer.getCurrentTrack();
                const stillActive = active && (
                    (active.id && baseTrack.id && String(active.id) === String(baseTrack.id)) ||
                    (active.title && baseTrack.title && active.title === baseTrack.title)
                );
                if (stillActive && isSidePanelVisible()) {
                    const liveQueue = AudioPlayer.queue || [];
                    const liveUpcoming = liveQueue.slice((AudioPlayer.currentIndex || 0) + 1);
                    renderSideRecommendations(getFilteredSideRecommendations(active, liveUpcoming), active);
                }
            }
        } catch (err) {
            console.warn('[SidePanel] recommendation fill failed:', err);
        } finally {
            _sideRecInFlight.delete(cacheKey);
        }
    }

    function renderSideRecommendations(tracks, baseTrack = null) {
        const list = sideNowPlayingContent?.querySelector('#sideRecommendations .side-recommendations-list');
        if (!list) return;
        const activeBase = baseTrack || AudioPlayer.getCurrentTrack() || null;
        const filtered = activeBase
            ? getFilteredSideRecommendations(activeBase, Array.isArray(tracks) ? tracks : [])
            : (Array.isArray(tracks) ? tracks : []).filter(t => t && t.title).slice(0, 5);
        const safeTracks = filtered.slice(0, 5);
        list.innerHTML = safeTracks.length
            ? safeTracks.map((t, index) => {
                const safeArt = sanitizeUrl(t.artwork || t.image || 'assets/omonk_logo.jpg', 'assets/omonk_logo.jpg');
                return `
                <button class="side-recommendation-row" type="button" data-recommendation-index="${index}">
                    <img src="${escapeHtml(safeArt)}" alt="" data-fallback-src="assets/omonk_logo.jpg">
                    <span class="side-recommendation-copy"><span class="side-recommendation-title">${escapeHtml(decodeHtmlEntities(t.title))}</span><span class="side-recommendation-artist">${escapeHtml(decodeHtmlEntities(t.artist || 'Unknown artist'))}</span></span>
                    <span class="side-recommendation-why">${escapeHtml(t._vibeWhy || 'Vibe match')}</span>
                </button>`;
            }).join('')
            : '<div class="side-recommendation-empty">Finding more songs that fit this vibe…</div>';
        list.querySelectorAll('[data-recommendation-index]').forEach(button => {
            button.addEventListener('click', () => {
                const selected = safeTracks[Number(button.dataset.recommendationIndex)];
                if (!selected) return;
                if (typeof AudioPlayer.isPodcastTrack === 'function' && AudioPlayer.isPodcastTrack(selected)) {
                    AudioPlayer.playTrack(selected, [selected], 0, true);
                } else {
                    AudioPlayer.playTrackWithVibeRadio(selected);
                }
            });
        });
    }

    let _lastSideTrackKey = '';
    function updateSidePanel(track) {
        if (!sidePanel || !sideNowPlayingContent) return;
        if (!isSidePanelVisible()) {
            _pendingSidePanelTrack = track || AudioPlayer.getCurrentTrack() || null;
            const queue = AudioPlayer.queue || [];
            const currentIdx = AudioPlayer.currentIndex || 0;
            const sideQueueCount = document.getElementById('sideQueueCount');
            if (sideQueueCount) {
                const countStr = String(Math.max(0, queue.length - (currentIdx + 1)));
                if (sideQueueCount.textContent !== countStr) sideQueueCount.textContent = countStr;
            }
            return;
        }
        _pendingSidePanelTrack = null;
        if (!track) {
            track = AudioPlayer.getCurrentTrack() || (AudioPlayer.queue && AudioPlayer.queue[0]) || {
                id: 'default_track',
                title: "Radhimaa - From \"Think Indie\"",
                artist: "Sai Abhyankkar, Nargis Teji, Asma Teji, Vivek, Sai Smriti",
                album: "Think Indie",
                artwork: "assets/foryou_latest_tamil.jpg"
            };
        }

        if (sideEmptyState) sideEmptyState.style.display = 'none';
        sideNowPlayingContent.style.display = 'flex';

        const art = sanitizeUrl(track.artwork || track.image || 'assets/foryou_radar.jpg', 'assets/foryou_radar.jpg');
        const cleanTitle = decodeHtmlEntities(track.title || 'Omonk Studio');
        const cleanArtist = decodeHtmlEntities((track.artist && track.artist !== 'undefined' && track.artist !== 'Unknown') ? track.artist : (track.primaryArtist || track.subtitle || 'Featured Artist'));
        const isPodcast = typeof AudioPlayer.isPodcastTrack === 'function' ? AudioPlayer.isPodcastTrack(track) : Boolean(track.isPodcast);
        const isLiked = likedTrackIds.has(String(track.id));
        const queue = AudioPlayer.queue || [];
        const currentIdx = AudioPlayer.currentIndex || 0;
        const upcoming = queue.slice(currentIdx + 1);
        const nextTrack = upcoming[0];
        const recommendationTracks = getFilteredSideRecommendations(track, upcoming);

        const sideQueueCount = document.getElementById('sideQueueCount');
        if (sideQueueCount) sideQueueCount.textContent = String(upcoming.length);

        const trackKey = `${track.id}|${cleanTitle}|${cleanArtist}|${art}|${isPodcast ? 'pod' : 'mus'}`;
        const hasCompleteNowPlayingBody = Boolean(
            sideNowPlayingContent.querySelector('#sideNowArt') &&
            sideNowPlayingContent.querySelector('.side-now-header-row') &&
            sideNowPlayingContent.querySelector('#sideRecommendations') &&
            sideNowPlayingContent.querySelector('#sideLyricsCard')
        );
        if (trackKey === _lastSideTrackKey && hasCompleteNowPlayingBody) {
            const addBtn = document.getElementById('sideNowAddBtn');
            if (addBtn) addBtn.classList.toggle('active', isLiked);
            const nextCard = document.getElementById('sideNextTrackCard');
            if (nextTrack) {
                const nextArt = sanitizeUrl(nextTrack.artwork || nextTrack.image || 'assets/omonk_logo.jpg', 'assets/omonk_logo.jpg');
                const nextTitle = decodeHtmlEntities(nextTrack.title || 'Track');
                const nextArtist = decodeHtmlEntities(nextTrack.artist || 'Featured Artist');
                if (nextCard) {
                    const img = nextCard.querySelector('.side-next-thumb');
                    const tEl = nextCard.querySelector('.side-next-title');
                    const aEl = nextCard.querySelector('.side-next-artist');
                    if (img && img.getAttribute('src') !== nextArt) img.src = nextArt;
                    if (tEl && tEl.textContent !== nextTitle) tEl.textContent = nextTitle;
                    if (aEl && aEl.textContent !== nextArtist) aEl.textContent = nextArtist;
                } else {
                    const creditsCard = sideNowPlayingContent.lastElementChild;
                    const div = document.createElement('div');
                    div.className = 'side-next-card';
                    div.id = 'sideNextTrackCard';
                    div.style.cursor = 'pointer';
                    div.innerHTML = `
                        <img class="side-next-thumb" src="${escapeHtml(nextArt)}" alt="${escapeHtml(nextTitle)}" data-fallback-src="assets/omonk_logo.jpg">
                        <div class="side-next-info">
                            <div class="side-next-label">Next in queue</div>
                            <div class="side-next-title">${escapeHtml(nextTitle)}</div>
                            <div class="side-next-artist" style="font-size: 12px; color: #b3b3b3;">${escapeHtml(nextArtist)}</div>
                        </div>
                        <button class="side-lyrics-preview-btn" id="sideOpenQueueTabBtn" style="flex-shrink: 0;">Open queue</button>
                    `;
                    div.addEventListener('click', () => switchSidePanelTab('queue'));
                    div.querySelector('#sideOpenQueueTabBtn')?.addEventListener('click', (e) => {
                        e.stopPropagation();
                        switchSidePanelTab('queue');
                    });
                    if (creditsCard) sideNowPlayingContent.insertBefore(div, creditsCard);
                    else sideNowPlayingContent.appendChild(div);
                }
            } else if (nextCard) {
                nextCard.remove();
            }
            if (window.Lyrics && typeof window.Lyrics.syncToSidePanel === 'function') {
                window.Lyrics.syncToSidePanel();
            }
            renderSideRecommendations(recommendationTracks, track);
            if (recommendationTracks.length < 5) ensureSideRecommendationsForTrack(track);
            return;
        }
        _lastSideTrackKey = trackKey;

        const artistMeta = isPodcast
            ? {
                name: cleanArtist,
                avatar: art,
                listeners: 'Verified Show',
                bio: decodeHtmlEntities(track.description || 'Streaming official podcast episode on Omonk.')
            }
            : getArtistMetadata(cleanArtist);

        const nextArt = nextTrack ? sanitizeUrl(nextTrack.artwork || nextTrack.image || 'assets/omonk_logo.jpg', 'assets/omonk_logo.jpg') : '';
        const nextTitle = nextTrack ? decodeHtmlEntities(nextTrack.title || 'Track') : '';
        const nextArtist = nextTrack ? decodeHtmlEntities(nextTrack.artist || 'Featured Artist') : '';
        const safeBannerCssUrl = sanitizeCssUrl(artistMeta.avatar, 'assets/omonk_logo.jpg');

        const html = `
            <!-- 1. Cover Artwork (Full Width, Rounded Corners) -->
            <div class="side-now-art-wrap">
                <img class="side-now-art" id="sideNowArt" src="${escapeHtml(art)}" alt="${escapeHtml(cleanTitle)}" data-fallback-src="assets/omonk_logo.jpg">
            </div>

            <!-- 2. Track Title Row with Add Button (+) & Artists Row Underneath -->
            <div class="side-now-header-row">
                <div class="side-now-title-row">
                    <div class="side-now-title" title="${escapeHtml(cleanTitle)}">${escapeHtml(cleanTitle)}</div>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <button class="side-add-circle-btn" id="sideNowShareBtn" title="Share Song" aria-label="Share Song">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <circle cx="18" cy="5" r="3"></circle>
                                <circle cx="6" cy="12" r="3"></circle>
                                <circle cx="18" cy="19" r="3"></circle>
                                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line>
                                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line>
                            </svg>
                        </button>
                        <button class="side-add-circle-btn ${isLiked ? 'active' : ''}" id="sideNowAddBtn" title="Save to Your Library or Playlist">
                            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
                                <circle cx="12" cy="12" r="10"></circle>
                                <line x1="12" y1="8" x2="12" y2="16"></line>
                                <line x1="8" y1="12" x2="16" y2="12"></line>
                            </svg>
                        </button>
                    </div>
                </div>
                <div class="side-now-artist" title="${escapeHtml(cleanArtist)}">${escapeHtml(cleanArtist)}</div>
            </div>

            <!-- 2.5 Studio DSP Card (32-bit Float, Sound Check -16 LUFS, Vocal Clarity +1.8 dB) -->
            <div class="side-dsp-card" id="sideDspCard">
                <div class="side-dsp-head">
                    <span class="side-dsp-title">Studio DSP</span>
                    <button type="button" class="side-dsp-badge mono-spec" id="sideDspOpenModalBtn" title="Configure Studio DSP">32-bit Float</button>
                </div>
                <div class="side-dsp-metrics mono-spec">
                    <div class="side-dsp-row">
                        <span>Sound Check</span>
                        <strong>${(typeof AudioPlayer !== 'undefined' && AudioPlayer.soundCheckEnabled === false) ? 'OFF' : '-16 LUFS'}</strong>
                    </div>
                    <div class="side-dsp-row">
                        <span>Vocal Clarity</span>
                        <strong>${(typeof AudioPlayer !== 'undefined' && AudioPlayer.vocalBoostEnabled === false) ? 'OFF' : '+1.8 dB'}</strong>
                    </div>
                </div>
                <div class="side-dsp-actions">
                    <button type="button" class="side-dsp-btn" id="sideDspLyricsBtn">🎤 Lyrics</button>
                    <button type="button" class="side-dsp-btn" id="sideDspPianoBtn">🎹 Piano Roll</button>
                </div>
            </div>

            <section class="side-recommendations" id="sideRecommendations">
                <div class="side-recommendations-heading">Recommended</div>
                <div class="side-recommendations-subtitle">Based on this song</div>
                <div class="side-recommendations-list"></div>
            </section>

            <!-- 3. Lyrics preview Card -->
            <div class="side-lyrics-preview-card" id="sideLyricsCard">
                <div class="side-lyrics-preview-header">
                    <span class="side-lyrics-preview-title">${isPodcast ? 'Episode Notes' : 'Lyrics preview'}</span>
                </div>
                <div class="side-lyrics-snippet" id="sideLyricsSnippet">
                    <span class="lyrics-l1">${isPodcast ? escapeHtml(decodeHtmlEntities(track.description || 'Streaming official podcast audio.')) : 'Sing along with real-time synchronized karaoke lyrics.'}</span>
                </div>
            </div>

            <!-- 4. About the artist / show Card -->
            <div class="side-about-card">
                <div class="side-about-banner" style="background-image: linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(18,18,18,0.92) 100%), url('${escapeHtml(safeBannerCssUrl)}');">
                    <div class="side-about-banner-title">${isPodcast ? 'About the show' : 'About the artist'}</div>
                </div>
                <div class="side-about-details">
                    <div class="side-about-header" style="display: flex; justify-content: space-between; align-items: center;">
                        <div>
                            <div class="side-about-name" style="font-size: 16px; font-weight: 800; color: #fff;">${escapeHtml(artistMeta.name)}</div>
                            <div class="side-about-meta" style="font-size: 13px; color: var(--text-muted);">${isPodcast ? 'Official Podcast' : `${escapeHtml(artistMeta.listeners)} monthly listeners`}</div>
                        </div>
                        <button class="btn-chip" id="sideFollowArtistBtn" style="border-radius: 20px; font-size: 11px; font-weight: 700; padding: 5px 14px; flex-shrink: 0; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #fff;">Follow</button>
                    </div>
                    <div class="side-about-body" style="font-size: 13px; color: rgba(255,255,255,0.7); line-height: 1.45;">${escapeHtml(artistMeta.bio)}</div>
                </div>
            </div>

            <!-- 5. Next in queue Card -->
            ${nextTrack ? `
            <div class="side-next-card" id="sideNextTrackCard" style="cursor: pointer;">
                <img class="side-next-thumb" src="${escapeHtml(nextArt)}" alt="${escapeHtml(nextTitle)}" data-fallback-src="assets/omonk_logo.jpg">
                <div class="side-next-info">
                    <div class="side-next-label">Next in queue</div>
                    <div class="side-next-title">${escapeHtml(nextTitle)}</div>
                    <div class="side-next-artist" style="font-size: 12px; color: #b3b3b3;">${escapeHtml(nextArtist)}</div>
                </div>
                <button class="side-lyrics-preview-btn" id="sideOpenQueueTabBtn" style="flex-shrink: 0;">Open queue</button>
            </div>
            ` : ''}

            <!-- 6. Audio Credits Card -->
            <div class="side-about-card" style="padding: 16px; gap: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="font-size: 14px; font-weight: 800; color: #fff;">Credits</span>
                    <span style="font-size: 12px; color: var(--text-muted);">${isPodcast ? 'Podcast Stream' : 'Studio DSP'}</span>
                </div>
                <div style="font-size: 13px; color: #fff; font-weight: 600;">${escapeHtml(cleanArtist)}</div>
                <div style="font-size: 11.5px; color: #a1a1aa;">${isPodcast ? 'Podcast Host • Creator' : 'Main Artist • Vocals'}</div>
                <div style="font-size: 13px; color: #fff; font-weight: 600; margin-top: 4px;">${isPodcast ? 'Podcast Audio Stream' : 'Playback format'}</div>
                <div style="font-size: 11.5px; color: #a1a1aa;">${isPodcast ? 'Official RSS / Direct Audio' : escapeHtml(AudioPlayer.getAudioFormatInfo(track).label)}</div>
            </div>
        `;

        sideNowPlayingContent.innerHTML = html;
        // Replacing the body should always start at the artwork/title, including
        // when the user opens the panel after it was hidden or the track changed.
        const nowPlayingBody = document.getElementById('sideBodyNowPlaying');
        if (nowPlayingBody) nowPlayingBody.scrollTop = 0;
        renderSideRecommendations(recommendationTracks, track);
        if (recommendationTracks.length < 5) ensureSideRecommendationsForTrack(track);

        if (window.Lyrics && typeof window.Lyrics.syncToSidePanel === 'function') {
            window.Lyrics.syncToSidePanel();
        }

        // Attach Spotify-Grade Card Listeners
        document.getElementById('sideNowLikeBtn')?.addEventListener('click', () => {
            playerLikeBtn?.click();
            const nowLiked = likedTrackIds.has(String(track.id));
            const btn = document.getElementById('sideNowLikeBtn');
            if (btn) {
                btn.innerHTML = nowLiked ? '❤️' : '🤍';
                btn.classList.toggle('active', nowLiked);
            }
        });

        document.getElementById('sideNowAddBtn')?.addEventListener('click', () => {
            openAddToPlaylistModal(track);
        });

        document.getElementById('sideNowShareBtn')?.addEventListener('click', () => {
            shareTrack(track);
        });

        document.getElementById('sideFollowArtistBtn')?.addEventListener('click', (e) => {
            const btn = e.currentTarget;
            const isFollowing = btn.textContent.trim() === 'Following';
            btn.textContent = isFollowing ? 'Follow' : 'Following';
            btn.style.color = isFollowing ? '#fff' : '#00d2ff';
            showToast(isFollowing ? `Unfollowed ${artistMeta.name}` : `Following ${artistMeta.name}`, '🧑‍🎤');
        });

        document.getElementById('sideLyricsCard')?.addEventListener('click', () => {
            openLyricsBtn?.click();
        });

        document.getElementById('sideOpenLyricsModalBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            openLyricsBtn?.click();
        });

        document.getElementById('sideNextTrackCard')?.addEventListener('click', () => {
            switchSidePanelTab('queue');
        });

        document.getElementById('sideOpenQueueTabBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            switchSidePanelTab('queue');
        });

        document.getElementById('sideDspOpenModalBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            openAudioStudioModal();
        });
        document.getElementById('sideDspLyricsBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            openLyricsBtn?.click();
        });
        document.getElementById('sideDspPianoBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            document.getElementById('openPianoBtn')?.click();
        });
    }

    // 5. Audio Player Event Callbacks & UI Sync
        // Mobile Download and Player Tap Bindings
    document.getElementById('playerMobileDownloadBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        playerDownloadBtn?.click();
    });

    document.querySelector('.player-now-playing')?.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        if (window.innerWidth <= 768) {
            openLyricsBtn?.click();
        }
    });

    
    // Desktop Player Bar Modern Download Button
    if (playerDownloadBtn) {
        playerDownloadBtn.addEventListener('click', async () => {
            const cur = AudioPlayer.getCurrentTrack();
            if (!cur) {
                showToast('No track currently playing', 'ℹ️');
                return;
            }
            playerDownloadBtn.classList.add('downloading');
            showToast(`Downloading "${cur.title}" for offline playback...`, '⬇️');
            try {
                const engine = window.OfflineEngine || window.OfflineManager;
                if (engine) {
                    const res = await engine.downloadTrackToFile(cur);
                    playerDownloadBtn.classList.remove('downloading');
                    playerDownloadBtn.classList.add('downloaded');
                    playerDownloadBtn.innerHTML = `
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="var(--color-primary, #00d2ff)">
                            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                        </svg>
                    `;
                    const sizeMsg = (res && res.sizeMB) ? ` (${res.sizeMB} MB)` : '';
                    showToast(`Downloaded "${cur.title}"${sizeMsg} for offline playback!`, '✅');
                    if (typeof updateOfflineUI === 'function') updateOfflineUI();
                } else {
                    throw new Error('Offline engine unavailable');
                }
            } catch (e) {
                playerDownloadBtn.classList.remove('downloading');
                showToast('Download: ' + (e.message || 'File download started'), 'ℹ️');
            }
        });
    }

    let _trackChangeUiRaf = null;
    AudioPlayer.onTrackChange = (track) => {
        const cleanTitle = decodeHtmlEntities(track.title || 'Omonk Studio');
        const cleanArtist = decodeHtmlEntities((track.artist && track.artist !== "undefined" && track.artist !== "Unknown") ? track.artist : (track.primaryArtist || track.subtitle || "Featured Artist"));
        track.title = cleanTitle;
        track.artist = cleanArtist;
        if (track.album) track.album = decodeHtmlEntities(track.album);
        playerTitle.textContent = cleanTitle;
        playerArtist.textContent = cleanArtist;
        playerArt.onerror = () => { playerArt.onerror = null; playerArt.src = 'icon-512.png'; };
        const activeArtUrl = sanitizeUrl(track.artwork || track.image || 'assets/omonk_logo.jpg', 'assets/omonk_logo.jpg');
        playerArt.src = activeArtUrl;

        // Live-sync visible track row thumbnail / artist / album if resolution upgraded artwork or metadata
        const trackIdStr = String(track.id || '');
        if (trackIdStr) {
            document.querySelectorAll('.track-row').forEach(row => {
                if (row.getAttribute('data-song-id') !== trackIdStr && row.getAttribute('data-track-id') !== trackIdStr) return;
                const thumbEl = row.querySelector('.track-thumb');
                if (thumbEl && activeArtUrl && thumbEl.getAttribute('src') !== activeArtUrl) {
                    thumbEl.src = activeArtUrl;
                }
                const artistEl = row.querySelector('.track-artist');
                if (artistEl && cleanArtist && artistEl.textContent !== cleanArtist) {
                    artistEl.textContent = cleanArtist;
                    artistEl.setAttribute('data-artist', cleanArtist);
                }
                const albumEl = row.querySelector('.track-album');
                if (albumEl && track.album && albumEl.textContent !== track.album) {
                    albumEl.textContent = track.album;
                }
            });
        }

        playerLikeBtn.textContent = likedTrackIds.has(String(track.id)) ? '❤️' : '🤍';
        playerLikeBtn.classList.toggle('liked', likedTrackIds.has(String(track.id)));

        if (_trackChangeUiRaf) cancelAnimationFrame(_trackChangeUiRaf);
        _trackChangeUiRaf = requestAnimationFrame(() => {
            _trackChangeUiRaf = null;
            if (!AudioPlayer.isCurrentTrack(track)) return;
            if (_skipNextDynamicUrlSync) {
                _skipNextDynamicUrlSync = false;
            } else {
                updateDynamicUrl(track);
            }

            const curPlayerDlBtn = document.getElementById('playerDownloadBtn');
            if (curPlayerDlBtn && window.OfflineManager) {
                const isDl = window.OfflineManager.isSongDownloaded(track.id);
                curPlayerDlBtn.classList.toggle('downloaded', isDl);
                curPlayerDlBtn.innerHTML = isDl ? `
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="var(--color-primary, #00d2ff)">
                        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                    </svg>
                ` : `
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <polyline points="8 12 12 16 16 12"></polyline>
                        <line x1="12" y1="8" x2="12" y2="16"></line>
                    </svg>
                `;
            }

            // Studio-grade format detection & interactive badge update
            if (typeof AudioPlayer.getAudioFormatInfo === 'function') {
                const fmt = AudioPlayer.getAudioFormatInfo(track);
                playerQualityBadge.textContent = fmt.label;
                playerQualityBadge.classList.toggle('hi-res', fmt.isLossless);
                playerQualityBadge.title = `${fmt.codec} • ${fmt.bitrate} • Click to open Audio Studio`;
            } else {
                playerQualityBadge.textContent = track.quality || 'Maximum Quality • 320 kbps AAC';
            }
            if (typeof refreshAudioStudioTelemetry === 'function') {
                refreshAudioStudioTelemetry(track);
            }

            lyricsTrackTitle.textContent = cleanTitle;
            lyricsTrackArtist.textContent = cleanArtist;

            syncAllSongRowPlayButtons(AudioPlayer.isPlaying || !AudioPlayer.audio.paused);

            // Spotify-style: Render side panel BEFORE loading lyrics so cached lyrics aren't overwritten
            updateSidePanel(track);
            if (window.innerWidth >= 1150 && sidePanel?.classList.contains('collapsed')) {
                openSidePanel('nowplaying');
            }

            Lyrics.loadLyricsForTrack(track);

            // Sync with Desktop Miniplayer
            if (typeof Miniplayer !== 'undefined' && Miniplayer.isOpen) {
                Miniplayer.onTrackChange(track);
            }
        });
    };

    let _queueUiRaf = null;
    AudioPlayer.onQueueChange = (queue, currentIndex) => {
        if (_queueUiRaf) return;
        _queueUiRaf = requestAnimationFrame(() => {
            _queueUiRaf = null;
            if (typeof renderSideQueueContent === 'function') {
                renderSideQueueContent();
            }
            const cur = AudioPlayer.getCurrentTrack();
            if (cur && typeof updateSidePanel === 'function') {
                updateSidePanel(cur);
            }
        });
    };

    AudioPlayer.onPlayStateChange = (isPlaying) => {
        if (playPauseBtn) {
            playPauseBtn.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');
            playPauseBtn.innerHTML = isPlaying ? `
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <rect x="6" y="4" width="4" height="16" rx="2"/>
                    <rect x="14" y="4" width="4" height="16" rx="2"/>
                </svg>
            ` : `
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/>
                </svg>
            `;
            playPauseBtn.title = isPlaying ? 'Pause' : 'Play';
        }
        if (playerArt) {
            playerArt.classList.toggle('is-playing', isPlaying);
        }
        const nowPlayingBars = document.getElementById('nowPlayingBars');
        if (nowPlayingBars) {
            nowPlayingBars.style.display = isPlaying ? 'inline-flex' : 'none';
        }

        // Sync all song row play/pause buttons & active states
        syncAllSongRowPlayButtons(isPlaying);
        const sidePlayPauseIcon = document.getElementById('sidePlayPauseIcon');
        if (sidePlayPauseIcon) {
            sidePlayPauseIcon.textContent = isPlaying ? '⏸' : '▶';
        }
        const sideNpPlayBtn = document.getElementById('sideNpPlayPauseBtn');
        if (sideNpPlayBtn) {
            sideNpPlayBtn.textContent = isPlaying ? '⏸' : '▶';
        }

        // Sync live lyrics timer state with play state
        if (window.Lyrics) {
            if (isPlaying && typeof window.Lyrics.startLiveSyncLoop === 'function') {
                window.Lyrics.startLiveSyncLoop();
            } else if (!isPlaying && typeof window.Lyrics.stopLiveSyncLoop === 'function') {
                window.Lyrics.stopLiveSyncLoop();
            }
        }

        // Sync with Desktop Miniplayer
        if (typeof Miniplayer !== 'undefined' && Miniplayer.isOpen) {
            Miniplayer.onPlayStateChange(isPlaying);
        }
    };

    let isScrubbing = false;
    let _lastTimeText = '';
    let _lastDurText = '';

    AudioPlayer.onTimeUpdate = (current, total) => {
        const curDur = (total && isFinite(total) && total > 0) ? total : (AudioPlayer.getCurrentTrack()?.duration || 0);
        const pct = curDur > 0 ? (current / curDur) * 100 : 0;
        const curStr = formatTime(current);
        const durStr = formatTime(curDur);
        if (!isScrubbing) {
            if (curStr !== _lastTimeText) {
                _lastTimeText = curStr;
                currentTimeEl.textContent = curStr;
            }
            if (durStr !== _lastDurText) {
                _lastDurText = durStr;
                totalDurationEl.textContent = durStr;
            }
            progressFill.style.width = `${pct}%`;
        }

        // Side panel elements update only when visible
        if (isSidePanelVisible()) {
            const sideCur = document.getElementById('sideNpCurTime') || document.getElementById('sideCurrentTime');
            const sideDur = document.getElementById('sideNpDurTime') || document.getElementById('sideTotalDuration');
            const sideFill = document.getElementById('sideNpProgressFill') || document.getElementById('sideProgressFill');
            if (sideCur && !isScrubbing && sideCur.textContent !== curStr) sideCur.textContent = curStr;
            if (sideDur && sideDur.textContent !== durStr) sideDur.textContent = durStr;
            if (sideFill && !isScrubbing) sideFill.style.width = `${pct}%`;
        }

        Lyrics.updateTime(current);

        // Sync with Desktop Miniplayer
        if (typeof Miniplayer !== 'undefined' && Miniplayer.isOpen) {
            Miniplayer.onTimeUpdate(current, curDur);
        }
    };

    AudioPlayer.onStatusMessage = (msg) => {
        showToast(msg, '🎵');
    };

    // Smooth Desktop & Mobile Scrubbing / Seeking
    function handleSeekFromPointer(e) {
        const rect = progressTrack.getBoundingClientRect();
        const clientX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
        const clickX = Math.max(0, Math.min(rect.width, clientX - rect.left));
        const pct = rect.width > 0 ? clickX / rect.width : 0;
        const duration = (AudioPlayer.audio.duration && isFinite(AudioPlayer.audio.duration)) ? AudioPlayer.audio.duration : (AudioPlayer.getCurrentTrack()?.duration || 0);
        if (duration > 0) {
            const seekTime = pct * duration;
            progressFill.style.width = `${pct * 100}%`;
            currentTimeEl.textContent = formatTime(seekTime);
            return seekTime;
        }
        return 0;
    }

    let _ignoreNextProgressClick = false;
    progressTrack.addEventListener('pointerdown', (e) => {
        isScrubbing = true;
        _ignoreNextProgressClick = false;
        try { progressTrack.setPointerCapture(e.pointerId); } catch (err) {}
        handleSeekFromPointer(e);
    });

    progressTrack.addEventListener('pointermove', (e) => {
        if (!isScrubbing) return;
        handleSeekFromPointer(e);
    });

    const endScrubbing = (e) => {
        if (!isScrubbing) return;
        isScrubbing = false;
        _ignoreNextProgressClick = true;
        setTimeout(() => { _ignoreNextProgressClick = false; }, 120);
        const seekTime = handleSeekFromPointer(e);
        AudioPlayer.seek(seekTime);
    };

    progressTrack.addEventListener('pointerup', endScrubbing);
    progressTrack.addEventListener('pointercancel', () => {
        isScrubbing = false;
        _ignoreNextProgressClick = false;
    });
    progressTrack.addEventListener('click', (e) => {
        if (_ignoreNextProgressClick) {
            _ignoreNextProgressClick = false;
            return;
        }
        const seekTime = handleSeekFromPointer(e);
        AudioPlayer.seek(seekTime);
    });

    playPauseBtn.addEventListener('click', (e) => {
        e.currentTarget?.blur();
        AudioPlayer.togglePlay();
    });
    prevBtn.addEventListener('click', () => {
        _canonicalHomePinned = false;
        AudioPlayer.prev();
    });
    nextBtn.addEventListener('click', () => {
        _canonicalHomePinned = false;
        AudioPlayer.next(true);
    });
    shuffleBtn.addEventListener('click', () => {
        const s = AudioPlayer.toggleShuffle();
        shuffleBtn.classList.toggle('active', s);
        showToast(s ? 'Shuffle On' : 'Shuffle Off', '🔀');
    });
    repeatBtn.addEventListener('click', () => {
        const r = AudioPlayer.toggleRepeat();
        repeatBtn.textContent = r === 'one' ? '🔂' : '🔁';
        repeatBtn.classList.toggle('active', r !== 'none');
        showToast(`Repeat: ${r}`, '🔁');
    });
    volumeSlider.addEventListener('input', () => {
        AudioPlayer.setVolume(parseFloat(volumeSlider.value));
    });
    muteBtn.addEventListener('click', () => {
        const muted = AudioPlayer.toggleMute();
        muteBtn.textContent = muted ? '🔇' : '🔊';
    });

    playerLikeBtn.addEventListener('click', () => {
        const current = AudioPlayer.getCurrentTrack();
        if (!current) return;
        toggleTrackLiked(current);
    });

    document.getElementById('playerDislikeBtn')?.addEventListener('click', () => {
        const current = AudioPlayer.getCurrentTrack();
        if (!current) return;
        dislikeTrack(current);
    });

    playerShareBtn?.addEventListener('click', () => {
        shareTrack(AudioPlayer.getCurrentTrack());
    });

// Handled by modern desktop playerDownloadBtn listener

    // 6. Lyrics Modal
    let _lyricsModalTransitionLock = false;
    function setLyricsModalOpen(open) {
        if (!lyricsModal || _lyricsModalTransitionLock) return;
        const isOpen = lyricsModal.classList.contains('active');
        if (isOpen === open) return;
        _lyricsModalTransitionLock = true;
        setTimeout(() => { _lyricsModalTransitionLock = false; }, 220);
        if (open) {
            closeSidePanel();
            lyricsModal.classList.add('active');
            const curTime = AudioPlayer?.audio?.currentTime || 0;
            requestAnimationFrame(() => {
                if (typeof Lyrics?.updateTime === 'function') Lyrics.updateTime(curTime, true);
                if (typeof Lyrics?.updateActiveLineDOM === 'function') Lyrics.updateActiveLineDOM(true);
                if (AudioPlayer?.audio && !AudioPlayer.audio.paused && typeof Lyrics?.startLiveSyncLoop === 'function') {
                    Lyrics.startLiveSyncLoop();
                }
            });
            setTimeout(() => {
                if (lyricsModal.classList.contains('active') && typeof Lyrics?.updateActiveLineDOM === 'function') {
                    Lyrics.updateActiveLineDOM(true);
                }
            }, 90);
        } else {
            lyricsModal.classList.remove('active');
        }
    }
    openLyricsBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        setLyricsModalOpen(true);
    });
    closeLyricsModalBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        setLyricsModalOpen(false);
    });
    lyricsModal?.addEventListener('click', (e) => {
        if (e.target === lyricsModal) setLyricsModalOpen(false);
    });

    // 7. Studio DSP & 10-Band Audio Studio
    function refreshAudioStudioTelemetry(track = null) {
        const telemetryEl = document.getElementById('audioStudioTelemetry');
        if (!telemetryEl || typeof AudioPlayer.getAudioFormatInfo !== 'function') return;
        const fmt = AudioPlayer.getAudioFormatInfo(track || AudioPlayer.getCurrentTrack());
        const resolution = fmt.sampleRate && fmt.bitDepth
            ? `${fmt.bitDepth}-bit / ${fmt.sampleRate % 1000 === 0 ? fmt.sampleRate / 1000 : (fmt.sampleRate / 1000).toFixed(1)} kHz`
            : 'source resolution unavailable';
        const soundCheckTxt = AudioPlayer.soundCheckEnabled ? '-16 LUFS ON' : 'OFF';
        const spatialTxt = AudioPlayer.spatialAudioEnabled ? 'Spatial ON' : 'Stereo Direct';
        const crossfadeTxt = AudioPlayer.crossfadeEnabled ? 'Automix ON' : 'OFF';
        const dspTxt = AudioPlayer.audioCtx ? '32-bit Float Active' : 'Direct Stream';
        const gainVal = Number(AudioPlayer.masterGainDb || 0);
        const gainTxt = gainVal > 0 ? `+${gainVal} dB` : '0 dB Ref';
        telemetryEl.innerHTML = `
            <span>Signal: <strong>${escapeHtml(fmt.bitrate)} ${escapeHtml(fmt.codec)}</strong> • <strong>${resolution}</strong> • <strong>${dspTxt}</strong></span>
            <span>Sound Check: <strong>${soundCheckTxt}</strong> • Stage: <strong>${spatialTxt}</strong> • Crossfade: <strong>${crossfadeTxt}</strong> • Gain: <strong>${gainTxt}</strong> • Limiter: <strong>-1.0 dBTP</strong></span>
        `;
    }

    function initEqualizerSliders() {
        const freqs = [32, 64, 125, 250, 500, '1k', '2k', '4k', '8k', '16k'];
        const activePreset = AudioPlayer.currentPreset || 'flat';
        const initialGains = typeof AudioPlayer.getEQPresetGains === 'function'
            ? AudioPlayer.getEQPresetGains(activePreset)
            : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

        eqSlidersWrap.innerHTML = '';
        freqs.forEach((freq, idx) => {
            const col = document.createElement('div');
            col.className = 'eq-band-col';
            const initVal = typeof initialGains[idx] === 'number' ? initialGains[idx] : 0;
            col.innerHTML = `
                <span class="eq-label">+12dB</span>
                <input type="range" class="eq-slider" min="-12" max="12" step="0.5" value="${initVal}" data-band="${idx}">
                <span class="eq-label">${freq}Hz</span>
            `;
            const slider = col.querySelector('input');
            slider.addEventListener('input', () => {
                AudioPlayer.setEQBand(idx, parseFloat(slider.value));
                refreshAudioStudioTelemetry();
            });
            eqSlidersWrap.appendChild(col);
        });

        const styleActiveChip = (btn, active) => {
            if (!btn) return;
            btn.classList.toggle('active', active);
            btn.style.background = active ? 'rgba(30, 215, 96, 0.24)' : '';
            btn.style.borderColor = active ? '#1ed760' : '';
            btn.style.color = active ? '#1ed760' : '';
            btn.style.fontWeight = active ? '700' : '';
        };

        document.querySelectorAll('[data-preset]').forEach(btn => {
            const preset = btn.getAttribute('data-preset');
            styleActiveChip(btn, preset === activePreset);
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-preset]').forEach(b => styleActiveChip(b, false));
                styleActiveChip(btn, true);
                AudioPlayer.setEQPreset(preset);
                const gains = typeof AudioPlayer.getEQPresetGains === 'function'
                    ? AudioPlayer.getEQPresetGains(preset)
                    : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
                document.querySelectorAll('.eq-slider').forEach((slider, i) => {
                    if (gains[i] !== undefined) slider.value = gains[i];
                });
                refreshAudioStudioTelemetry();
                showToast(`EQ Preset: ${btn.textContent.trim()}`, '🎚️');
            });
        });

        // Dedicated Reset Button
        const eqResetBtn = document.getElementById('eqResetBtn');
        eqResetBtn?.addEventListener('click', () => {
            document.querySelectorAll('[data-preset]').forEach(b => styleActiveChip(b, false));
            styleActiveChip(document.querySelector('[data-preset="flat"]'), true);
            AudioPlayer.setEQPreset('flat');
            document.querySelectorAll('.eq-slider').forEach(slider => {
                slider.value = 0;
            });
            refreshAudioStudioTelemetry();
            showToast('Equalizer reset to 0 dB Bit-Perfect Flat', '↺');
        });

        // Streaming Quality Tier Selector (Master 320kbps / High 160kbps / Data Saver 96kbps)
        const currentQuality = AudioPlayer.streamQuality || 'master';
        document.querySelectorAll('[data-stream-quality]').forEach(btn => {
            const tier = btn.getAttribute('data-stream-quality');
            styleActiveChip(btn, tier === currentQuality);
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-stream-quality]').forEach(b => styleActiveChip(b, false));
                styleActiveChip(btn, true);
                const fmt = AudioPlayer.setStreamQuality(tier);
                refreshAudioStudioTelemetry();
                showToast(`Streaming Quality: ${fmt.label}`, '🎧');
            });
        });

        // Master Output Headroom Calibration Selector (0 dB Ref / +3 dB / +6 dB)
        const savedAlacGain = String(AudioPlayer.masterGainDb ?? 0);
        document.querySelectorAll('[data-alac-gain]').forEach(btn => {
            const val = btn.getAttribute('data-alac-gain');
            styleActiveChip(btn, val === savedAlacGain);
            btn.addEventListener('click', () => {
                document.querySelectorAll('[data-alac-gain]').forEach(b => styleActiveChip(b, false));
                styleActiveChip(btn, true);
                const db = parseFloat(btn.getAttribute('data-alac-gain'));
                AudioPlayer.setStudioMasterGain(db);
                refreshAudioStudioTelemetry();
                showToast(`Master Output: ${db > 0 ? '+' + db + ' dB' : '0 dB Reference'}`, '🎧');
            });
        });

        // Apple Sound Check (-16 LUFS) Toggle
        const toggleSoundCheckBtn = document.getElementById('toggleSoundCheckBtn');
        const updateSoundCheckBtnState = () => {
            if (!toggleSoundCheckBtn) return;
            const active = AudioPlayer.soundCheckEnabled;
            toggleSoundCheckBtn.classList.toggle('active', active);
            toggleSoundCheckBtn.style.background = active ? 'rgba(30, 215, 96, 0.22)' : 'rgba(255, 255, 255, 0.05)';
            toggleSoundCheckBtn.style.borderColor = active ? '#1ed760' : 'rgba(255, 255, 255, 0.15)';
            toggleSoundCheckBtn.style.color = active ? '#1ed760' : '#a1a1aa';
            toggleSoundCheckBtn.innerHTML = `<span>🎚️ Sound Check (-16 LUFS): ${active ? 'ON' : 'OFF'}</span>`;
        };
        updateSoundCheckBtnState();
        toggleSoundCheckBtn?.addEventListener('click', () => {
            AudioPlayer.setSoundCheck(!AudioPlayer.soundCheckEnabled);
            updateSoundCheckBtnState();
            refreshAudioStudioTelemetry();
            showToast(`Sound Check: ${AudioPlayer.soundCheckEnabled ? 'Consistent -16 LUFS ON' : 'OFF'}`, '🎚️');
        });

        // Spatial Soundstage Toggle
        const toggleSpatialAudioBtn = document.getElementById('toggleSpatialAudioBtn');
        const updateSpatialBtnState = () => {
            if (!toggleSpatialAudioBtn) return;
            const active = AudioPlayer.spatialAudioEnabled;
            toggleSpatialAudioBtn.classList.toggle('active', active);
            toggleSpatialAudioBtn.style.background = active ? 'rgba(30, 215, 96, 0.22)' : 'rgba(255, 255, 255, 0.05)';
            toggleSpatialAudioBtn.style.borderColor = active ? '#1ed760' : 'rgba(255, 255, 255, 0.15)';
            toggleSpatialAudioBtn.style.color = active ? '#1ed760' : '#a1a1aa';
            toggleSpatialAudioBtn.innerHTML = `<span>🫧 Spatial Soundstage: ${active ? 'ON (Wide M/S)' : 'OFF'}</span>`;
        };
        updateSpatialBtnState();
        toggleSpatialAudioBtn?.addEventListener('click', () => {
            AudioPlayer.setSpatialAudio(!AudioPlayer.spatialAudioEnabled);
            updateSpatialBtnState();
            refreshAudioStudioTelemetry();
            if (AudioPlayer.getCurrentTrack() && AudioPlayer.onTrackChange) {
                AudioPlayer.onTrackChange(AudioPlayer.getCurrentTrack());
            }
            showToast(`Spatial Soundstage: ${AudioPlayer.spatialAudioEnabled ? 'Wide Stereo Stage ON' : 'Direct Stereo'}`, '🫧');
        });

        // Vocal Clarity Boost Toggle
        const toggleVocalBoostBtn = document.getElementById('toggleVocalBoostBtn');
        const updateVocalBtnState = () => {
            if (!toggleVocalBoostBtn) return;
            const active = AudioPlayer.vocalClarityEnabled;
            toggleVocalBoostBtn.classList.toggle('active', active);
            toggleVocalBoostBtn.style.background = active ? 'rgba(30, 215, 96, 0.22)' : 'rgba(255, 255, 255, 0.05)';
            toggleVocalBoostBtn.style.borderColor = active ? '#1ed760' : 'rgba(255, 255, 255, 0.15)';
            toggleVocalBoostBtn.style.color = active ? '#1ed760' : '#a1a1aa';
            toggleVocalBoostBtn.innerHTML = `<span>🎙️ Vocal Clarity: ${active ? 'ON (+1.8 dB)' : 'OFF (Bypassed)'}</span>`;
        };
        updateVocalBtnState();
        toggleVocalBoostBtn?.addEventListener('click', () => {
            AudioPlayer.setVocalClarity(!AudioPlayer.vocalClarityEnabled);
            updateVocalBtnState();
            refreshAudioStudioTelemetry();
            showToast(`Vocal Clarity: ${AudioPlayer.vocalClarityEnabled ? 'Active (+1.8 dB)' : 'Bypassed'}`, '🎙️');
        });

        // Sub-Bass Tightener Toggle
        const toggleAntiVibrationBtn = document.getElementById('toggleAntiVibrationBtn');
        const updateAntiVibrationBtnState = () => {
            if (!toggleAntiVibrationBtn) return;
            const active = AudioPlayer.antiVibrationEnabled;
            toggleAntiVibrationBtn.classList.toggle('active', active);
            toggleAntiVibrationBtn.style.background = active ? 'rgba(30, 215, 96, 0.22)' : 'rgba(255, 255, 255, 0.05)';
            toggleAntiVibrationBtn.style.borderColor = active ? '#1ed760' : 'rgba(255, 255, 255, 0.15)';
            toggleAntiVibrationBtn.style.color = active ? '#1ed760' : '#a1a1aa';
            toggleAntiVibrationBtn.innerHTML = `<span>🎧 Sub-Bass Tightener: ${active ? 'ON (28Hz)' : 'OFF (Full Sub)'}</span>`;
        };
        updateAntiVibrationBtnState();
        toggleAntiVibrationBtn?.addEventListener('click', () => {
            AudioPlayer.setAntiVibration(!AudioPlayer.antiVibrationEnabled);
            updateAntiVibrationBtnState();
            refreshAudioStudioTelemetry();
            showToast(`Sub-Bass Tightener: ${AudioPlayer.antiVibrationEnabled ? 'Active (28Hz)' : 'Bypassed'}`, '🎧');
        });

        // Automix Crossfade Toggle
        const toggleCrossfadeBtn = document.getElementById('toggleCrossfadeBtn');
        const updateCrossfadeBtnState = () => {
            if (!toggleCrossfadeBtn) return;
            const active = AudioPlayer.crossfadeEnabled !== false;
            toggleCrossfadeBtn.classList.toggle('active', active);
            toggleCrossfadeBtn.style.background = active ? 'rgba(30, 215, 96, 0.22)' : 'rgba(255, 255, 255, 0.05)';
            toggleCrossfadeBtn.style.borderColor = active ? '#1ed760' : 'rgba(255, 255, 255, 0.15)';
            toggleCrossfadeBtn.style.color = active ? '#1ed760' : '#a1a1aa';
            toggleCrossfadeBtn.innerHTML = `<span>🌊 Automix Crossfade: ${active ? 'ON' : 'OFF'}</span>`;
        };
        updateCrossfadeBtnState();
        toggleCrossfadeBtn?.addEventListener('click', () => {
            AudioPlayer.setCrossfade(!AudioPlayer.crossfadeEnabled);
            updateCrossfadeBtnState();
            refreshAudioStudioTelemetry();
            showToast(`Automix Crossfade: ${AudioPlayer.crossfadeEnabled ? 'Smooth Transitions ON' : 'OFF'}`, '🌊');
        });
    }
    initEqualizerSliders();

    // ==============================================================
    // 7.5. Sound & Cinema Audio Technology System & Modal Controller
    // ==============================================================
    function initCinemaAudioSystem() {
        refreshAudioStudioTelemetry();
    }
    initCinemaAudioSystem();

    const openAudioStudioModal = () => {
        refreshAudioStudioTelemetry();
        eqModal?.classList.add('active');
    };
    openEQBtn?.addEventListener('click', openAudioStudioModal);
    playerQualityBadge?.addEventListener('click', openAudioStudioModal);
    closeEQModalBtn?.addEventListener('click', () => eqModal?.classList.remove('active'));
    eqModal?.addEventListener('click', (e) => {
        if (e.target === eqModal) eqModal.classList.remove('active');
    });

    // 8. Universal Playlist Importer Modal
    openImportModalBtn?.addEventListener('click', () => {
        if (importStatus) importStatus.textContent = '';
        if (executeImportBtn) executeImportBtn.disabled = false;
        importModal?.classList.add('active');
    });
    closeImportModalBtn?.addEventListener('click', () => importModal?.classList.remove('active'));

    document.querySelectorAll('[data-import-tab]').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('[data-import-tab]').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const target = tab.getAttribute('data-import-tab');
            document.getElementById('importTabSpotify').style.display = target === 'spotify' ? 'block' : 'none';
            document.getElementById('importTabYouTube').style.display = target === 'youtube' ? 'block' : 'none';
            document.getElementById('importTabText').style.display = target === 'text' ? 'block' : 'none';
            if (importStatus) importStatus.textContent = '';
        });
    });

    executeImportBtn?.addEventListener('click', async () => {
        const activeTab = document.querySelector('[data-import-tab].active')?.getAttribute('data-import-tab') || 'spotify';
        const spInput = document.getElementById('spotifyImportUrl')?.value.trim() || '';
        const ytInput = document.getElementById('youtubeImportUrl')?.value.trim() || '';
        const txtInput = document.getElementById('textImportContent')?.value.trim() || '';
        const rawInput = (activeTab === 'spotify' ? spInput : (activeTab === 'youtube' ? ytInput : txtInput)) || spInput || ytInput || txtInput;

        if (!rawInput) {
            if (importStatus) importStatus.textContent = 'Please paste a valid link or tracklist first.';
            showToast('Enter a playlist URL or tracklist', '⚠️');
            return;
        }
        if (activeTab === 'youtube' && !/youtube\.com|youtu\.be|spotify\.com|spotify:/i.test(rawInput) && /^https?:\/\//i.test(rawInput)) {
            if (importStatus) importStatus.textContent = 'Please enter a valid YouTube playlist or video URL.';
            showToast('Invalid YouTube URL', '⚠️');
            return;
        }

        executeImportBtn.disabled = true;
        importStatus.textContent = 'Connecting to audio resolver...';

        try {
            let result = null;

            // Platform auto-detection
            if (/spotify\.com|spotify:/i.test(rawInput)) {
                result = await Importer.importSpotify(rawInput, (pct, msg) => importStatus.textContent = msg);
            } else if (/youtube\.com|youtu\.be/i.test(rawInput)) {
                result = await Importer.importYouTube(rawInput, (pct, msg) => importStatus.textContent = msg);
            } else if (activeTab === 'text' || (txtInput && !spInput && !ytInput)) {
                result = await Importer.importText(rawInput, 'Imported Tracklist', (pct, msg) => importStatus.textContent = msg);
            } else if (activeTab === 'spotify') {
                result = await Importer.importSpotify(rawInput, (pct, msg) => importStatus.textContent = msg);
            } else {
                result = await Importer.importYouTube(rawInput, (pct, msg) => importStatus.textContent = msg);
            }

            if (result && result.tracks && result.tracks.length > 0) {
                const count = result.tracks.length;
                const skipped = result._importReport?.skippedCount || 0;
                const msg = skipped > 0
                    ? `Imported ${count} track${count === 1 ? '' : 's'} (${skipped} unavailable skipped)`
                    : `Imported ${count} track${count === 1 ? '' : 's'}!`;
                importStatus.textContent = msg;
                showToast(msg, '🎉');
                importModal.classList.remove('active');
                renderView('library');
                // Immediately play imported single song directly
                if (count === 1 && window.AudioPlayer) {
                    await window.AudioPlayer.playTrack(result.tracks[0], result.tracks, 0);
                } else if (count > 1 && result.id && typeof Importer.repairPlaylistArtwork === 'function') {
                    result._autoArtworkRepaired = true;
                    Importer.repairPlaylistArtwork(result.id, { force: false }).then(repRes => {
                        if (repRes && repRes.updated > 0) {
                            if (currentView === 'playlist-detail') {
                                renderPlaylistDetailView(result.id);
                            } else if (currentView === 'library') {
                                const matchingCard = Array.from(document.querySelectorAll('.media-card[data-playlist-id]'))
                                    .find(el => el.getAttribute('data-playlist-id') === String(result.id));
                                const cardImg = matchingCard?.querySelector('.card-img');
                                if (cardImg && repRes.playlist?.artwork) {
                                    cardImg.src = sanitizeUrl(repRes.playlist.artwork, 'icon-512.png');
                                }
                            }
                        }
                    }).catch(() => {});
                }
            }
        } catch (err) {
            importStatus.textContent = `Error: ${err.message}`;
        } finally {
            executeImportBtn.disabled = false;
        }
    });

    // 9. Offline Mode Toggle
    offlineModeToggle?.addEventListener('change', () => {
        const isOffline = offlineModeToggle.checked;
        if (isOffline) {
            showToast('Offline Mode Active: Showing cached library', '💾');
            renderView('offline');
        } else {
            showToast('Online Mode: High quality streaming active', '🌐');
            renderView('home');
        }
    });




    // 3I. Browse All View
    async function renderBrowseView() {
        const categories = [
            { id: 'music', title: 'Music', color: 'cat-pink', art: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=300', query: 'pop hits' },
            { id: 'podcasts', title: 'Podcasts', color: 'cat-emerald', art: 'https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=300', query: 'podcast' },
            { id: 'made_for_you', title: 'Made For You', color: 'cat-navy', art: 'https://images.unsplash.com/photo-1498038432885-c6f3f1b912ee?w=300', query: 'vibes' },
            { id: 'new_releases', title: 'New Releases', color: 'cat-olive', art: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=300', query: 'new hits' },
            { id: 'rain', title: 'Rain & Monsoon', color: 'cat-ocean', art: 'https://images.unsplash.com/photo-1518495973542-4542c06a5843?w=300', query: 'rain melody' },
            { id: 'party', title: 'Party & Dance', color: 'cat-bollywood', art: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=300', query: 'dance party hits' },
            { id: 'chill', title: 'Chill & Lo-Fi', color: 'cat-amber', art: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=300', query: 'chill lofi vibes' },
            { id: 'workout', title: 'Workout', color: 'cat-violet', art: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=300', query: 'workout high energy' },
            { id: 'acoustic', title: 'Acoustic', color: 'cat-gold', art: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=300', query: 'acoustic unplugged' },
            { id: 'indie', title: 'Indie & Pop', color: 'cat-teal', art: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=300', query: 'indie pop hits' },
            { id: 'romantic', title: 'Romantic', color: 'cat-neon', art: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300', query: 'romantic love melodies' }
        ];

        let html = `
            <div class="section-header">
                <div class="section-title-wrap">
                    <h1 class="section-title">Browse all</h1>
                    <span class="section-subtitle">Explore categories, moods, and genres</span>
                </div>
            </div>

            <div class="browse-all-grid">
                ${categories.map(c => `
                    <div class="category-tile ${escapeHtml(c.color)}" data-cat-query="${escapeHtml(c.query)}" data-cat-title="${escapeHtml(c.title)}">
                        <div class="category-tile-title">${escapeHtml(c.title)}</div>
                        <img class="category-tile-art" src="${escapeHtml(sanitizeUrl(c.art, 'icon-512.png'))}" alt="${escapeHtml(c.title)}" loading="lazy" data-fallback-src="icon-512.png">
                    </div>
                `).join('')}
            </div>
        `;

        contentScroll.innerHTML = html;

        document.querySelectorAll('[data-cat-query]').forEach(tile => {
            const loadCategoryTracks = async () => {
                const q = tile.getAttribute('data-cat-query');
                const title = tile.getAttribute('data-cat-title') || 'Music';
                globalSearchInput.value = title;
                contentScroll.innerHTML = '<div style="text-align:center; padding: 40px;"><div class="pulse-loader"></div><p style="color:var(--text-muted); margin-top:8px;">Loading ' + escapeHtml(title) + ' tracks...</p></div>';
                try {
                    const res = await fetch(`${API_PREFIX}/api/search?q=${encodeURIComponent(q)}&limit=20`);
                    if (!res.ok) throw new Error(`Search request failed with HTTP ${res.status}`);
                    const data = await res.json();
                    if (data && data.success === false) throw new Error('The music search service could not complete this request.');
                    const results = Array.isArray(data?.results) ? data.results : [];
                    setActiveViewSongs(results);
                    const resultContent = results.length
                        ? `<div class="track-table">${renderTrackRowsHtml(results)}</div>`
                        : `<div class="category-empty-state" role="status" style="text-align:center;padding:40px 24px;color:var(--text-muted);">
                               <h3 style="color:var(--text-primary);">No tracks found</h3>
                               <p>There are no available tracks for this category right now.</p>
                               <button type="button" class="btn-chip" data-category-retry>Try Again</button>
                           </div>`;
                    contentScroll.innerHTML = `
                        <div class="section-header">
                            <div class="section-title-wrap">
                                <h1 class="section-title">${escapeHtml(title)}</h1>
                                <span class="section-subtitle">${results.length} Omonk Studio Tracks</span>
                            </div>
                        </div>
                        ${resultContent}
                    `;
                    if (results.length) bindTrackRowEvents(results);
                    else contentScroll.querySelector('[data-category-retry]')?.addEventListener('click', loadCategoryTracks, { once: true });
                } catch (error) {
                    console.error('[Browse] Failed to load category:', title, error);
                    contentScroll.innerHTML = `
                        <div class="category-load-error" role="alert" style="text-align:center;padding:48px 24px;">
                            <h2>Unable to load ${escapeHtml(title)}</h2>
                            <p style="color:var(--text-muted);">Check your connection and try again. Your library and playlists are unchanged.</p>
                            <button type="button" class="btn-primary" data-category-retry>Try Again</button>
                        </div>
                    `;
                    contentScroll.querySelector('[data-category-retry]')?.addEventListener('click', loadCategoryTracks, { once: true });
                }
            };
            tile.addEventListener('click', loadCategoryTracks);
        });
    }

    // --- Device Profile Manager & UI Bindings ---
    const openDeviceProfileBtn = document.getElementById('openDeviceProfileBtn');
    const profileModal = document.getElementById('profileModal');
    const closeProfileModalBtn = document.getElementById('closeProfileModalBtn');
    const profileModalList = document.getElementById('profileModalList');
    const newProfileNameInput = document.getElementById('newProfileNameInput');
    const createProfileSubmitBtn = document.getElementById('createProfileSubmitBtn');
    const profileDeviceIcon = document.getElementById('profileDeviceIcon');
    const profileDeviceName = document.getElementById('profileDeviceName');

    function updateProfileDisplay() {
        if (!window.ProfileManager) return;
        const active = ProfileManager.getActiveProfile();
        if (profileDeviceIcon) profileDeviceIcon.textContent = active.avatar || '💻';
        if (profileDeviceName) profileDeviceName.textContent = active.name || 'Personal Studio';
    }

    function renderProfileModalList() {
        if (!window.ProfileManager) return;
        const profiles = ProfileManager.getAllProfiles();
        const active = ProfileManager.getActiveProfile();
        const stats = ProfileManager.getDeviceStorageStats();

        profileModalList.innerHTML = profiles.map(p => `
            <div class="profile-item-row ${p.id === active.id ? 'active' : ''}" data-profile-id="${escapeHtml(p.id)}">
                <div class="profile-row-info">
                    <div class="profile-row-avatar">${escapeHtml(p.avatar || '🎧')}</div>
                    <div>
                        <div class="profile-row-name">${escapeHtml(p.name)}</div>
                        <div class="profile-row-meta">${escapeHtml(p.device || 'Local Device')} • Created ${escapeHtml(new Date(p.createdAt).toLocaleDateString())}</div>
                    </div>
                </div>
                ${p.id === active.id 
                    ? '<span class="profile-active-tag">Active on Device</span>' 
                    : '<button class="btn-chip" style="font-size: 11px; padding: 4px 10px;">Switch</button>'}
            </div>
        `).join('') + `
            <div style="font-size: 11.5px; color: var(--text-muted); margin-top: 6px; padding: 6px 12px; background: rgba(255,255,255,0.02); border-radius: 8px;">
                💾 Device Storage: ${stats.approxKB} KB stored across ${stats.totalEntries} entries on this browser instance.
            </div>
        `;

        profileModalList.querySelectorAll('.profile-item-row').forEach(row => {
            row.addEventListener('click', async () => {
                const pid = row.getAttribute('data-profile-id');
                if (pid && pid !== active.id) {
                    ProfileManager.switchProfile(pid);
                    clearTrackSelection();
                    await loadLikedTracks();
                    if (window.Importer) await Importer.loadPlaylists();
                    AudioPlayer.restorePlaybackState();
                    updateProfileDisplay();
                    renderProfileModalList();
                    profileModal.classList.remove('active');
                    renderView(currentView);
                    showToast(`Switched profile: ${ProfileManager.getActiveProfile().name}`, '💻');
                }
            });
        });
    }

    openDeviceProfileBtn?.addEventListener('click', () => {
        renderProfileModalList();
        profileModal.classList.add('active');
    });

    closeProfileModalBtn?.addEventListener('click', () => {
        profileModal.classList.remove('active');
    });

    createProfileSubmitBtn?.addEventListener('click', async () => {
        const name = newProfileNameInput.value.trim();
        if (!name) {
            showToast('Please enter a profile name', '⚠️');
            return;
        }
        const created = ProfileManager.createProfile(name, '🎧');
        newProfileNameInput.value = '';
        ProfileManager.switchProfile(created.id);
        clearTrackSelection();
        await loadLikedTracks();
        if (window.Importer) await Importer.loadPlaylists();
        updateProfileDisplay();
        renderProfileModalList();
        profileModal.classList.remove('active');
        renderView(currentView);
        showToast(`Created & switched to ${created.name}!`, '✨');
    });

    updateProfileDisplay();

    // --- Restore Currently Playing Song on Refresh (only if not opening a shared track deep link) ---
    setTimeout(() => {
        const hasDeepLink = new URLSearchParams(window.location.search).has('track') || 
                            new URLSearchParams(window.location.search).has('title') || 
                            new URLSearchParams(window.location.search).has('song');
        if (hasDeepLink) {
            console.log('[AudioPlayer] Deep link active, skipping previous session playback restore.');
            return;
        }
        const restoredTrack = AudioPlayer.restorePlaybackState();
        if (restoredTrack && (restoredTrack.title || (restoredTrack.track && restoredTrack.track.title))) {
            const t = restoredTrack.title ? restoredTrack : restoredTrack.track;
            console.log('[AudioPlayer] Restored last playing song on refresh:', t.title);
        }
    }, 50);


    // ================= DYNAMIC SHAREABLE URL & DEEP LINK ENGINE =================
    function getShareUrlForTrack(track) {
        if (!track || !track.title) return window.location.href;
        const origin = window.location.origin;
        let pathname = window.location.pathname;

        const url = new URL(origin + pathname);
        if (track.id) url.searchParams.set('track', String(track.id));
        if (track.title) url.searchParams.set('title', track.title);
        if (track.artist && track.artist !== 'undefined' && track.artist !== 'Unknown') {
            url.searchParams.set('artist', track.artist);
        }
        url.searchParams.delete('_v');
        url.searchParams.delete('_t');

        return url.toString();
    }
    window.getShareUrlForTrack = getShareUrlForTrack;

    function updateDynamicUrl(track) {
        if (!track || !track.title || _canonicalHomePinned) return;
        try {
            const cleanTitle = decodeHtmlEntities(track.title);
            const cleanArtist = (track.artist && track.artist !== 'undefined' && track.artist !== 'Unknown')
                ? decodeHtmlEntities(track.artist)
                : '';
            const url = new URL(getCanonicalBaseUrl());
            if (track.id) url.searchParams.set('track', String(track.id));
            if (cleanTitle) url.searchParams.set('title', cleanTitle);
            if (cleanArtist) {
                url.searchParams.set('artist', cleanArtist);
            }

            const targetUrl = url.toString();
            if (window.location.href !== targetUrl) {
                window.history.replaceState(
                    { trackId: track.id, title: cleanTitle, artist: cleanArtist },
                    `${cleanTitle} • Omonk`,
                    targetUrl
                );
            }
            const nextDocTitle = `${cleanTitle} • ${cleanArtist || 'Omonk'}`;
            if (document.title !== nextDocTitle) {
                document.title = nextDocTitle;
            }
        } catch (e) {
            console.warn('[DynamicURL] Update failed:', e);
        }
    }
    window.updateDynamicUrl = updateDynamicUrl;

    async function shareTrack(track) {
        if (!track) {
            track = AudioPlayer.getCurrentTrack();
        }
        if (!track || !track.title) {
            showToast('Select a song to share', 'ℹ️');
            return;
        }

        const shareUrl = getShareUrlForTrack(track);
        const artistName = (track.artist && track.artist !== 'undefined') ? track.artist : 'Featured Artist';
        const shareTitle = `${track.title} - ${artistName}`;
        const shareText = `Listen to "${track.title}" by ${artistName} on Omonk:`;

        if (navigator.share && typeof navigator.share === 'function') {
            try {
                await navigator.share({
                    title: shareTitle,
                    text: shareText,
                    url: shareUrl
                });
                showToast('Shared successfully!', '🔗');
                return;
            } catch (err) {
                if (err && err.name === 'AbortError') {
                    return;
                }
            }
        }

        copyToClipboard(shareUrl, `Link copied: Share "${track.title}" with friends`);
    }
    window.shareTrack = shareTrack;

    function copyToClipboard(text, successMsg = 'Link copied to clipboard!') {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => {
                showToast(successMsg, '🔗');
            }).catch(() => {
                fallbackCopyExec(text, successMsg);
            });
        } else {
            fallbackCopyExec(text, successMsg);
        }
    }

    function fallbackCopyExec(text, successMsg) {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            ta.style.top = '0';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            if (ok) {
                showToast(successMsg, '🔗');
            } else {
                prompt('Copy share link:', text);
            }
        } catch (e) {
            prompt('Copy share link:', text);
        }
    }

    async function handleDeepLinkTrack() {
        const dlToken = ++_deepLinkRequestToken;
        let params = new URLSearchParams(window.location.search);
        if (!params.has('track') && !params.has('song') && !params.has('title') && window.location.hash.includes('?')) {
            params = new URLSearchParams(window.location.hash.substring(window.location.hash.indexOf('?')));
        }
        const trackId = params.get('track') || params.get('song') || params.get('id');
        const title = params.get('title') || '';
        const artist = params.get('artist') || '';

        if (!trackId && !title) return false;

        console.log('[DeepLink] Ingesting shared URL:', { trackId, title, artist });
        showToast(`Shared song detected: Loading "${title || trackId}"...`, '🔗');

        let targetTrack = null;

        // 1. Try finding in current memory pools
        if (trackId) {
            targetTrack = findTrackById(trackId);
        }

        // 2. Try match by title in AllSongPool
        if (!targetTrack && title && window.AllSongPool && window.AllSongPool.length > 0) {
            const cleanT = title.toLowerCase().trim();
            targetTrack = window.AllSongPool.find(s => s.title && s.title.toLowerCase().trim() === cleanT);
        }

        // 3. Resolve via /api/resolve
        if (!targetTrack && title) {
            try {
                const res = await fetch(`${API_PREFIX}/api/resolve?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist || '')}`);
                if (dlToken !== _deepLinkRequestToken) return false;
                if (res.ok) {
                    const data = await res.json();
                    if (data.success && data.track) {
                        targetTrack = data.track;
                    }
                }
            } catch (e) {
                console.warn('[DeepLink] Resolve API error:', e);
            }
        }

        if (dlToken !== _deepLinkRequestToken) return false;

        // 4. Fallback search via /api/search
        if (!targetTrack && (title || trackId)) {
            try {
                const q = (title && artist) ? `${title} ${artist}` : (title || trackId);
                const res = await fetch(`${API_PREFIX}/api/search?q=${encodeURIComponent(q)}&limit=5`);
                if (dlToken !== _deepLinkRequestToken) return false;
                if (res.ok) {
                    const data = await res.json();
                    const list = data.results || data.songs || [];
                    if (list.length > 0) {
                        targetTrack = list[0];
                    }
                }
            } catch (e) {
                console.warn('[DeepLink] Search API fallback error:', e);
            }
        }

        if (dlToken !== _deepLinkRequestToken) return false;

        // 5. Minimal resilient candidate if network was unreachable
        if (!targetTrack && title) {
            targetTrack = {
                id: trackId || `deep_${Date.now()}`,
                title: title,
                artist: artist || 'Featured Artist',
                album: 'Shared Track',
                artwork: 'icon-512.png',
                duration: 210
            };
        }

        if (targetTrack) {
            if (dlToken !== _deepLinkRequestToken) return false;
            showToast(`Playing shared song: "${targetTrack.title}"`, '🎵');
            try {
                await AudioPlayer.playTrackWithVibeRadio(targetTrack);
            } catch (err) {
                console.warn('[DeepLink] Autoplay gesture required by browser:', err);
                showToast(`Tap anywhere to play "${targetTrack.title}"`, '▶️');
                const startOnGesture = () => {
                    document.removeEventListener('click', startOnGesture);
                    document.removeEventListener('touchend', startOnGesture);
                    if (AudioPlayer.audio.paused) {
                        AudioPlayer.audio.play().catch(() => {});
                    }
                };
                document.addEventListener('click', startOnGesture, { once: true });
                document.addEventListener('touchend', startOnGesture, { once: true });
            }
            return true;
        }
        return false;
    }
    window.handleDeepLinkTrack = handleDeepLinkTrack;

    // Popstate navigation: keep view, URL & player synchronized on back/forward
    window.addEventListener('popstate', (e) => {
        _canonicalHomePinned = false;
        const params = new URLSearchParams(window.location.search);
        const hasTrackParams = params.has('track') || params.has('title') || params.has('song');
        if (e.state && (e.state.trackId || e.state.title)) {
            const cur = AudioPlayer.getCurrentTrack();
            if (!cur || (String(cur.id) !== String(e.state.trackId) && cur.title !== e.state.title)) {
                const track = findTrackById(e.state.trackId) || { id: e.state.trackId, title: e.state.title, artist: e.state.artist };
                _skipNextDynamicUrlSync = true;
                AudioPlayer.playTrackWithVibeRadio(track);
            }
        } else if (hasTrackParams) {
            handleDeepLinkTrack();
        } else if (e.state?.isCanonicalHome || !hasTrackParams) {
            _deepLinkRequestToken++;
            renderView('home');
        }
    });

    // ================= HELPER & SONG ROW SYNC =================
    function findTrackById(songId) {
        if (!songId) return null;
        const sId = String(songId);
        if (typeof allLoadedSongs !== 'undefined' && allLoadedSongs && allLoadedSongs.length > 0) {
            const t = allLoadedSongs.find(s => String(s.id) === sId);
            if (t) return t;
        }
        if (window.allLoadedSongs && window.allLoadedSongs.length > 0) {
            const t = window.allLoadedSongs.find(s => String(s.id) === sId);
            if (t) return t;
        }
        if (typeof currentSearchPayload !== 'undefined' && currentSearchPayload) {
            if (currentSearchPayload.songs) {
                const t = currentSearchPayload.songs.find(s => String(s.id) === sId);
                if (t) return t;
            }
            if (currentSearchPayload.topResult && String(currentSearchPayload.topResult.id) === sId) {
                return currentSearchPayload.topResult;
            }
        }
        if (AudioPlayer.queue) {
            const t = AudioPlayer.queue.find(s => String(s.id) === sId);
            if (t) return t;
        }
        if (window.AllSongPool) {
            const t = window.AllSongPool.find(s => String(s.id) === sId);
            if (t) return t;
        }
        return null;
    }
    window.findTrackById = findTrackById;

    function syncAllSongRowPlayButtons(isPlaying) {
        const cur = AudioPlayer.getCurrentTrack();
        const curId = cur ? String(cur.id) : null;
        const isActuallyPlaying = cur && !AudioPlayer.audio.paused && !AudioPlayer.audio.ended;

        document.querySelectorAll('.track-row').forEach(row => {
            const rowId = String(row.getAttribute('data-song-id') || row.getAttribute('data-track-id') || '');
            const isCurrent = curId && rowId === curId;
            const isThisPlaying = isCurrent && isActuallyPlaying;

            row.classList.toggle('playing', isThisPlaying);
            row.classList.toggle('active-track', isCurrent);

            const playBtn = row.querySelector('.row-play-btn');
            if (playBtn) {
                const trackName = (row.querySelector('.track-name span')?.textContent || 'Song').trim();
                playBtn.classList.toggle('is-playing', isThisPlaying);
                playBtn.setAttribute('aria-label', isThisPlaying ? `Pause ${trackName}` : `Play ${trackName}`);
                playBtn.setAttribute('title', isThisPlaying ? 'Pause' : 'Play');
            }

            const bars = row.querySelector('.playing-bars');
            const rankNum = row.querySelector('.rank-number');
            if (bars && rankNum) {
                if (isThisPlaying) {
                    bars.style.display = 'inline-flex';
                    rankNum.style.display = 'none';
                } else {
                    bars.style.display = 'none';
                    rankNum.style.display = 'inline-block';
                }
            }
        });

        // Also sync spotify-song-row elements if present
        document.querySelectorAll('.spotify-song-row').forEach(row => {
            const rowId = String(row.getAttribute('data-song-id') || '');
            const isCurrent = curId && rowId === curId;
            const isThisPlaying = isCurrent && isActuallyPlaying;

            row.classList.toggle('playing', isThisPlaying);
            const iconWrap = row.querySelector('.spotify-song-play-icon');
            if (iconWrap) {
                iconWrap.innerHTML = isThisPlaying ? `
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                        <rect x="6" y="4" width="4" height="16" rx="2"/>
                        <rect x="14" y="4" width="4" height="16" rx="2"/>
                    </svg>
                ` : `
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                        <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/>
                    </svg>
                `;
            }
        });

        // Also sync Top Result Play Button in Search
        const topResultBtn = document.getElementById('playTopResultBtn');
        const topResultCard = document.getElementById('topResultCard');
        if (topResultBtn && topResultCard && curId) {
            const topId = topResultCard.getAttribute('data-song-id') || topResultBtn.getAttribute('data-song-id');
            if (topId && topId === curId) {
                topResultBtn.innerHTML = isActuallyPlaying ? `
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                        <rect x="6" y="4" width="4" height="16" rx="2"/>
                        <rect x="14" y="4" width="4" height="16" rx="2"/>
                    </svg>
                ` : `
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                        <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l11.08-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z"/>
                    </svg>
                `;
            }
        }
    }
    window.syncAllSongRowPlayButtons = syncAllSongRowPlayButtons;

    function handleSongPlayPauseToggle(target, pool = null, idx = 0) {
        _canonicalHomePinned = false;
        let track = (typeof target === 'object' && target !== null) ? target : findTrackById(target);
        if (!track && typeof target === 'string') {
            track = findTrackById(target);
        }
        if (!track) {
            console.warn('[PlayPauseToggle] Track not found:', target);
            return;
        }

        const cur = AudioPlayer.getCurrentTrack();
        const audio = AudioPlayer.audio;

        // 1. If clicking on currently loaded song:
        // Pause if playing, resume from current position if paused (do not restart)
        if (cur && (String(cur.id) === String(track.id) || (cur.title && track.title && cur.title === track.title))) {
            if (audio.paused) {
                AudioPlayer.togglePlay();
                syncAllSongRowPlayButtons(true);
            } else {
                audio.pause();
                syncAllSongRowPlayButtons(false);
            }
            return;
        }

        // 2. Clicking a song or episode that is not playing:
        const isPodcast = Boolean(
            track.isPodcast ||
            track.quality === 'Podcast Audio Stream' ||
            track.type === 'podcast' ||
            String(track.id || '').startsWith('pod_') ||
            currentView === 'podcasts' ||
            currentView === 'podcast-detail'
        );
        const isAlbumContext = currentView === 'album' || currentView === 'album-detail';
        const isPlaylistContext = currentView === 'playlist' || currentView === 'playlist-detail' || currentView === 'liked' || currentView === 'offline';
        const cleanTitle = decodeHtmlEntities(track.title || 'Track');

        if (isPodcast || isAlbumContext || isPlaylistContext) {
            const effectivePool = (pool && Array.isArray(pool) && pool.length > 0) ? pool : (typeof allLoadedSongs !== 'undefined' && allLoadedSongs.length > 0 ? allLoadedSongs : (window.allLoadedSongs || [track]));
            const trackIdx = effectivePool.findIndex(t => String(t.id) === String(track.id) || (t.title && track.title && t.title === track.title));
            const finalIdx = trackIdx >= 0 ? trackIdx : idx;

            if (isPodcast) AudioPlayer.isShuffled = false;
            AudioPlayer.isSequentialContext = true;
            AudioPlayer.currentContext = isPodcast ? 'podcast' : (isAlbumContext ? 'album' : 'playlist');
            AudioPlayer.playTrack(track, effectivePool, finalIdx, true);
            syncAllSongRowPlayButtons(true);
            showToast(`Playing "${cleanTitle}"`, isPodcast ? '🎙️' : '▶️');
        } else {
            // In Search, Home, Hits, Discover, Artists, or general tracks:
            // When manually playing one song, seed with dynamic Spotify Vibe Recommendation
            // matching the acoustic vibe, language, and mood of the selected track!
            AudioPlayer.isSequentialContext = false;
            AudioPlayer.currentContext = 'vibe';
            AudioPlayer.playTrackWithVibeRadio(track);
            syncAllSongRowPlayButtons(true);
            showToast(`Playing "${cleanTitle}" with Vibe Flow`, '✨');
        }
    }
    window.handleSongPlayPauseToggle = handleSongPlayPauseToggle;

    // ================= GLOBAL SPACE BAR SHORTCUT & BLUR =================
    // ONE global keydown listener on document for the Space key
    window.addEventListener('keydown', (e) => {
        if (e.code === 'Space' || e.key === ' ' || e.keyCode === 32) {
            const active = document.activeElement;
            const isInput = active && (
                active.tagName === 'INPUT' ||
                active.tagName === 'TEXTAREA' ||
                active.tagName === 'SELECT' ||
                active.isContentEditable ||
                active.getAttribute('contenteditable') === 'true'
            );
            if (isInput) return; // Allow space in text inputs

            e.preventDefault();
            e.stopPropagation();

            if (active && (active.tagName === 'BUTTON' || active.getAttribute('role') === 'button')) {
                active.blur();
            }

            AudioPlayer.togglePlay();
        }
    }, true);

    // Blur buttons after click to prevent double toggle on subsequent Space bar press
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('button, [role="button"]');
        if (btn) {
            btn.blur();
        }
    }, true);

    // Event delegation on contentScroll for dynamically rendered song rows & cards
    if (contentScroll) {
        contentScroll.addEventListener('click', (e) => {
            // Share button clicked anywhere in track rows
            const rowShare = e.target.closest('[data-action="share"]');
            if (rowShare) {
                e.preventDefault();
                e.stopPropagation();
                const row = rowShare.closest('.track-row, .spotify-song-row');
                const songId = row?.getAttribute('data-song-id') || row?.getAttribute('data-track-id');
                const targetTrack = findTrackById(songId);
                if (targetTrack) {
                    shareTrack(targetTrack);
                }
                return;
            }

            // Row play/pause button clicked
            const playBtn = e.target.closest('.row-play-btn');
            if (playBtn) {
                e.preventDefault();
                e.stopPropagation();
                playBtn.blur();
                const row = playBtn.closest('.track-row');
                const songId = playBtn.getAttribute('data-song-id') || row?.getAttribute('data-track-id');
                if (songId) {
                    handleSongPlayPauseToggle(songId, null, 0);
                }
                return;
            }

            // Spotify style song play icon clicked
            const spotPlay = e.target.closest('.spotify-song-play-icon');
            if (spotPlay) {
                e.preventDefault();
                e.stopPropagation();
                const row = spotPlay.closest('.spotify-song-row');
                const songId = row?.getAttribute('data-song-id');
                if (songId) {
                    handleSongPlayPauseToggle(songId, null, 0);
                }
                return;
            }
        });
    }

    // ================= EXPORT / IMPORT BACKUP (NO LOGIN) =================
    async function requestPersistentStorage() {
        if (navigator.storage && navigator.storage.persist) {
            try {
                const isPersisted = await navigator.storage.persisted();
                if (!isPersisted) {
                    const granted = await navigator.storage.persist();
                    console.log('[Storage] Persistent storage granted:', granted);
                }
            } catch (e) {
                console.warn('[Storage] Persistent storage request error:', e);
            }
        }
    }

    function checkBackupStatus() {
        const exportBtn = document.getElementById('exportBtn');
        if (!exportBtn) return;
        const lastBackup = localStorage.getItem('omonk_last_backup_timestamp');
        const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
        const now = Date.now();

        if (!lastBackup || (now - parseInt(lastBackup, 10)) > FOURTEEN_DAYS_MS) {
            exportBtn.classList.add('needs-backup');
            exportBtn.setAttribute('title', 'Backup recommended: More than 14 days since last backup');
        } else {
            exportBtn.classList.remove('needs-backup');
            exportBtn.setAttribute('title', 'Export backup of playlists, likes & settings');
        }
    }

    const BACKUP_SKIP_KEYS = new Set([
        'omonk_last_backup_timestamp',
        'last_backup_timestamp',
        'omonk_build_v',
        'omonk_dismissed_update',
        'omonk_api_origin',
        'lossless_active_profile_id_v1'
    ]);
    const SCOPED_PROFILE_SUFFIXES = [
        'playlists',
        'user_imported_playlists',
        'liked_tracks_ids',
        'liked_tracks_data',
        'recommender_state_v1',
        'sp_taste_profile_v1',
        'playback_state',
        'blocked_artists',
        'blocked_tracks'
    ];

    function inferBackupBaseKey(key) {
        if (!key || typeof key !== 'string') return { isScoped: false, legacy: false, profileId: null, baseKey: key };
        for (const suffix of SCOPED_PROFILE_SUFFIXES) {
            if (key === suffix) {
                const baseKey = suffix === 'user_imported_playlists' ? 'playlists' : suffix;
                return { isScoped: false, legacy: true, profileId: null, baseKey };
            }
            if (key.startsWith('lossless_') && key.endsWith('_' + suffix)) {
                const profileId = key.slice('lossless_'.length, -(suffix.length + 1));
                const baseKey = suffix === 'user_imported_playlists' ? 'playlists' : suffix;
                return { isScoped: true, legacy: false, profileId, baseKey };
            }
        }
        return { isScoped: false, legacy: false, profileId: null, baseKey: key };
    }

    function detectPrimaryBackupProfileId(incomingData, explicitActiveProfileId) {
        if (explicitActiveProfileId && typeof explicitActiveProfileId === 'string') {
            return explicitActiveProfileId;
        }
        if (incomingData && typeof incomingData.lossless_active_profile_id_v1 === 'string' && incomingData.lossless_active_profile_id_v1.trim()) {
            return incomingData.lossless_active_profile_id_v1.trim();
        }
        const scopedProfIds = new Set();
        for (const key of Object.keys(incomingData || {})) {
            const info = inferBackupBaseKey(key);
            if (info.isScoped && info.profileId) scopedProfIds.add(info.profileId);
        }
        if (scopedProfIds.has('prof_local_primary')) return 'prof_local_primary';
        return scopedProfIds.values().next().value || null;
    }

    function remapBackupEntries(incomingData, explicitActiveProfileId = null, targetProfId = null) {
        const activeTarget = targetProfId || ((window.ProfileManager && window.ProfileManager.getActiveProfileId)
            ? window.ProfileManager.getActiveProfileId()
            : 'prof_local_primary');
        const sourcePrimary = detectPrimaryBackupProfileId(incomingData, explicitActiveProfileId);
        const remapped = {};

        for (const [rawKey, rawVal] of Object.entries(incomingData || {})) {
            if (!rawKey || BACKUP_SKIP_KEYS.has(rawKey) || rawVal === undefined || rawVal === null) {
                continue;
            }
            const valStr = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
            const info = inferBackupBaseKey(rawKey);
            if (info.legacy) {
                remapped[`lossless_${activeTarget}_${info.baseKey}`] = valStr;
                continue;
            }
            if (info.isScoped) {
                if (!sourcePrimary || info.profileId === sourcePrimary) {
                    remapped[`lossless_${activeTarget}_${info.baseKey}`] = valStr;
                } else {
                    remapped[`lossless_${info.profileId}_${info.baseKey}`] = valStr;
                }
                continue;
            }
            remapped[rawKey] = valStr;
        }

        // Keep liked_tracks_ids and liked_tracks_data consistent on target profile
        const idsKey = `lossless_${activeTarget}_liked_tracks_ids`;
        const dataKey = `lossless_${activeTarget}_liked_tracks_data`;
        try {
            const dataTracks = remapped[dataKey] ? JSON.parse(remapped[dataKey]) : [];
            const idList = remapped[idsKey] ? JSON.parse(remapped[idsKey]) : [];
            if (Array.isArray(dataTracks) && dataTracks.length > 0) {
                const mergedIds = new Set(Array.isArray(idList) ? idList.map(x => String(x)) : []);
                for (const t of dataTracks) {
                    if (t && t.id) mergedIds.add(String(t.id));
                }
                remapped[idsKey] = JSON.stringify(Array.from(mergedIds));
            }
        } catch (e) {}

        return { remapped, targetProfId: activeTarget, sourcePrimary };
    }

    function deepMergeTrackObject(existingTrack, incomingTrack) {
        if (!existingTrack) return incomingTrack;
        if (!incomingTrack) return existingTrack;
        return {
            ...incomingTrack,
            ...existingTrack,
            artwork: existingTrack.artwork || incomingTrack.artwork || '',
            image: existingTrack.image || incomingTrack.image || '',
            streamUrl: existingTrack.streamUrl || incomingTrack.streamUrl || '',
            language: existingTrack.language || incomingTrack.language || '',
            album: existingTrack.album || incomingTrack.album || ''
        };
    }

    function mergeNumericAndCollectionState(currentObj, incomingObj) {
        const merged = { ...currentObj };
        for (const [k, inVal] of Object.entries(incomingObj || {})) {
            const curVal = merged[k];
            if (Array.isArray(curVal) && Array.isArray(inVal)) {
                if (k === 'history' || k === 'recentTracks') {
                    const seen = new Set();
                    const combined = [...inVal, ...curVal].filter(item => {
                        if (!item) return false;
                        const sig = typeof item === 'object'
                            ? `${item.id || item.trackId || item.title || ''}::${item.playedAt || item.timestamp || ''}`
                            : String(item);
                        if (seen.has(sig)) return false;
                        seen.add(sig);
                        return true;
                    });
                    merged[k] = combined.slice(-500);
                } else {
                    merged[k] = Array.from(new Set([...curVal.map(String), ...inVal.map(String)]));
                }
            } else if (curVal && inVal && typeof curVal === 'object' && typeof inVal === 'object' && !Array.isArray(curVal) && !Array.isArray(inVal)) {
                const subMerged = { ...curVal };
                for (const [sk, sv] of Object.entries(inVal)) {
                    if (typeof subMerged[sk] === 'number' && typeof sv === 'number') {
                        subMerged[sk] = Math.max(subMerged[sk], sv);
                    } else if (subMerged[sk] && sv && typeof subMerged[sk] === 'object' && typeof sv === 'object' && !Array.isArray(subMerged[sk]) && !Array.isArray(sv)) {
                        subMerged[sk] = mergeNumericAndCollectionState(subMerged[sk], sv);
                    } else if (subMerged[sk] === undefined) {
                        subMerged[sk] = sv;
                    }
                }
                merged[k] = subMerged;
            } else if (curVal === undefined) {
                merged[k] = inVal;
            }
        }
        return merged;
    }

    function exportBackup() {
        try {
            if (window.Importer && typeof window.Importer.savePlaylists === 'function') {
                window.Importer.savePlaylists();
            }
            saveLikedTracks();

            const exportData = {};
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (!key || BACKUP_SKIP_KEYS.has(key)) {
                    continue;
                }
                exportData[key] = localStorage.getItem(key);
            }

            const now = new Date();
            const year = now.getFullYear();
            const month = String(now.getMonth() + 1).padStart(2, '0');
            const day = String(now.getDate()).padStart(2, '0');
            const filename = `my-music-site-backup-${year}-${month}-${day}.json`;
            const activeProfileId = (window.ProfileManager && window.ProfileManager.getActiveProfileId)
                ? window.ProfileManager.getActiveProfileId()
                : 'prof_local_primary';

            const payload = {
                app: 'my-music-site',
                version: '1.1',
                activeProfileId,
                exportedAt: now.toISOString(),
                data: exportData
            };

            const jsonStr = JSON.stringify(payload, null, 2);
            const blob = new Blob([jsonStr], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => {
                try { URL.revokeObjectURL(url); } catch (e) {}
            }, 60000);

            if (IS_NATIVE_CAPACITOR && typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined') {
                try {
                    const shareFile = new File([jsonStr], filename, { type: 'application/json' });
                    if (!navigator.canShare || navigator.canShare({ files: [shareFile] })) {
                        navigator.share({ files: [shareFile], title: 'Omonk Backup', text: 'Omonk playlists, liked tracks & studio preferences backup' }).catch(() => {});
                    }
                } catch (e) {}
            }

            localStorage.setItem('omonk_last_backup_timestamp', Date.now().toString());
            checkBackupStatus();
            requestPersistentStorage();

            showToast(`Backup exported (${filename})`, '💾');
        } catch (err) {
            console.error('[Backup Export Error]', err);
            showToast('Failed to export backup: ' + (err.message || 'Unknown error'), '⚠️');
        }
    }

    function mergeBackupData(incomingData, explicitActiveProfileId = null) {
        const { remapped, targetProfId } = remapBackupEntries(incomingData, explicitActiveProfileId);

        for (const [key, rawVal] of Object.entries(remapped)) {
            const currentVal = localStorage.getItem(key);
            if (!currentVal) {
                localStorage.setItem(key, rawVal);
                continue;
            }

            try {
                const currentObj = JSON.parse(currentVal);
                const incomingObj = JSON.parse(rawVal);
                const keyInfo = inferBackupBaseKey(key);

                if (key === 'lossless_device_profiles_v1' && Array.isArray(currentObj) && Array.isArray(incomingObj)) {
                    const profMap = new Map();
                    currentObj.forEach(p => { if (p && p.id) profMap.set(p.id, p); });
                    incomingObj.forEach(p => { if (p && p.id && !profMap.has(p.id)) profMap.set(p.id, p); });
                    localStorage.setItem(key, JSON.stringify(Array.from(profMap.values())));
                    continue;
                }

                if (Array.isArray(currentObj) && Array.isArray(incomingObj)) {
                    if (keyInfo.baseKey === 'playlists') {
                        const mergedPlaylists = [...currentObj];
                        for (const inPl of incomingObj) {
                            if (!inPl || typeof inPl !== 'object') continue;
                            const existingPl = mergedPlaylists.find(p => p.id === inPl.id || (p.name && inPl.name && p.name.toLowerCase() === inPl.name.toLowerCase()));
                            if (!existingPl) {
                                mergedPlaylists.push(inPl);
                            } else {
                                const trackMap = new Map();
                                (existingPl.tracks || []).forEach(t => { if (t && t.id) trackMap.set(String(t.id), t); });
                                (inPl.tracks || []).forEach(t => {
                                    if (t && t.id) {
                                        const tid = String(t.id);
                                        trackMap.set(tid, deepMergeTrackObject(trackMap.get(tid), t));
                                    }
                                });
                                existingPl.tracks = Array.from(trackMap.values());
                            }
                        }
                        localStorage.setItem(key, JSON.stringify(mergedPlaylists));
                        continue;
                    }

                    if (keyInfo.baseKey === 'liked_tracks_data') {
                        const likedMap = new Map();
                        currentObj.forEach(t => { if (t && t.id) likedMap.set(String(t.id), t); });
                        incomingObj.forEach(t => {
                            if (t && t.id) {
                                const tid = String(t.id);
                                likedMap.set(tid, deepMergeTrackObject(likedMap.get(tid), t));
                            }
                        });
                        localStorage.setItem(key, JSON.stringify(Array.from(likedMap.values())));
                        const idsKey = `lossless_${targetProfId}_liked_tracks_ids`;
                        const curIds = JSON.parse(localStorage.getItem(idsKey) || '[]');
                        const mergedIdSet = new Set([...(Array.isArray(curIds) ? curIds.map(String) : []), ...likedMap.keys()]);
                        localStorage.setItem(idsKey, JSON.stringify(Array.from(mergedIdSet)));
                        continue;
                    }

                    const mergedSet = new Set([...currentObj.map(x => String(x)), ...incomingObj.map(x => String(x))]);
                    localStorage.setItem(key, JSON.stringify(Array.from(mergedSet)));
                    continue;
                }

                if (typeof currentObj === 'object' && typeof incomingObj === 'object' && currentObj !== null && incomingObj !== null) {
                    const mergedObj = (keyInfo.baseKey === 'recommender_state_v1' || keyInfo.baseKey === 'sp_taste_profile_v1')
                        ? mergeNumericAndCollectionState(currentObj, incomingObj)
                        : { ...currentObj, ...incomingObj };
                    localStorage.setItem(key, JSON.stringify(mergedObj));
                    continue;
                }
            } catch (e) {
                // Non-JSON scalar: keep current value
            }
        }
        return targetProfId;
    }

    function replaceBackupData(payload) {
        const incomingData = payload?.data || payload || {};
        const targetProfId = (window.ProfileManager && window.ProfileManager.getActiveProfileId)
            ? window.ProfileManager.getActiveProfileId()
            : 'prof_local_primary';
        const prevApiOrigin = localStorage.getItem('omonk_api_origin');
        const { remapped } = remapBackupEntries(incomingData, payload?.activeProfileId || null, targetProfId);

        localStorage.clear();
        if (prevApiOrigin) {
            localStorage.setItem('omonk_api_origin', prevApiOrigin);
        }
        for (const [k, v] of Object.entries(remapped)) {
            localStorage.setItem(k, v);
        }

        // Guarantee active profile ID remains valid inside lossless_device_profiles_v1
        localStorage.setItem('lossless_active_profile_id_v1', targetProfId);
        try {
            const profs = JSON.parse(localStorage.getItem('lossless_device_profiles_v1') || '[]');
            if (Array.isArray(profs) && !profs.some(p => p && p.id === targetProfId)) {
                profs.unshift({
                    id: targetProfId,
                    name: 'Personal Studio',
                    device: (window.ProfileManager && window.ProfileManager.detectDeviceName) ? window.ProfileManager.detectDeviceName() : 'Personal Device',
                    avatar: '💻',
                    createdAt: Date.now()
                });
                localStorage.setItem('lossless_device_profiles_v1', JSON.stringify(profs));
            }
        } catch (e) {}
        localStorage.setItem('omonk_build_v', CURRENT_APP_VERSION);
        localStorage.setItem('omonk_last_backup_timestamp', Date.now().toString());
        return targetProfId;
    }

    async function syncRestoredStateToIndexedDB(targetProfId) {
        if (window.ProfileManager && typeof window.ProfileManager.init === 'function') {
            window.ProfileManager.init();
        }
        const prof = targetProfId || ((window.ProfileManager && window.ProfileManager.getActiveProfileId)
            ? window.ProfileManager.getActiveProfileId()
            : 'prof_local_primary');

        // Re-sync Playlists to memory + IndexedDB
        let playlists = [];
        try {
            playlists = JSON.parse(localStorage.getItem(`lossless_${prof}_playlists`) || '[]');
            if (!Array.isArray(playlists)) playlists = [];
        } catch (e) { playlists = []; }
        if (window.Importer) {
            window.Importer.playlists = playlists;
            if (typeof window.Importer.savePlaylists === 'function') window.Importer.savePlaylists();
        }
        if (window.OfflineEngine && typeof window.OfflineEngine.replacePlaylistsInDB === 'function') {
            await window.OfflineEngine.replacePlaylistsInDB(playlists).catch(() => {});
        }

        // Re-sync Liked Tracks to memory + IndexedDB
        await loadLikedTracks();
        saveLikedTracks();
        if (window.OfflineEngine && typeof window.OfflineEngine.replaceLikedTracksInDB === 'function') {
            await window.OfflineEngine.replaceLikedTracksInDB(Array.from(likedTracksMap.values())).catch(() => {});
        }

        // Re-sync Recommender state to memory + IndexedDB
        if (window.Recommender) {
            if (typeof window.Recommender.reloadForProfile === 'function') {
                window.Recommender.reloadForProfile();
            }
            if (typeof window.Recommender.syncStateToIndexedDB === 'function') {
                await window.Recommender.syncStateToIndexedDB().catch(() => {});
            }
        }
    }

    if (typeof window !== 'undefined') {
        window.OmonkBackup = {
            inferBackupBaseKey,
            remapBackupEntries,
            exportBackup,
            mergeBackupData,
            replaceBackupData,
            syncRestoredStateToIndexedDB
        };
    }

    function initBackupAndRestore() {
        const exportBtn = document.getElementById('exportBtn');
        const importBtn = document.getElementById('importBtn');
        const importFile = document.getElementById('importFile');
        const backupRestoreModal = document.getElementById('backupRestoreModal');
        const closeBackupRestoreModalBtn = document.getElementById('closeBackupRestoreModalBtn');
        const confirmReplaceBackupBtn = document.getElementById('confirmReplaceBackupBtn');
        const confirmMergeBackupBtn = document.getElementById('confirmMergeBackupBtn');
        const cancelBackupRestoreBtn = document.getElementById('cancelBackupRestoreBtn');
        const backupFileInfo = document.getElementById('backupFileInfo');

        let pendingBackupPayload = null;

        exportBtn?.addEventListener('click', () => {
            exportBtn.blur();
            exportBackup();
        });

        importBtn?.addEventListener('click', () => {
            importBtn.blur();
            if (importFile) {
                importFile.value = '';
                importFile.click();
            }
        });

        importFile?.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = async (ev) => {
                try {
                    const text = ev.target.result;
                    let parsed;
                    try {
                        parsed = JSON.parse(text);
                    } catch (err) {
                        showToast('Invalid JSON file. Please select a valid backup JSON.', '⚠️');
                        return;
                    }

                    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
                        showToast('Invalid backup format: missing data payload.', '⚠️');
                        return;
                    }

                    const validApps = ['my-music-site', 'omonk-music', 'omonk', 'lossless-music'];
                    if (!parsed.app || !validApps.includes(String(parsed.app).toLowerCase())) {
                        showToast(`Invalid backup file: Unsupported app id "${parsed.app || 'unknown'}".`, '⚠️');
                        return;
                    }

                    pendingBackupPayload = parsed;
                    if (backupFileInfo) {
                        const exportDate = parsed.exportedAt ? new Date(parsed.exportedAt).toLocaleString() : 'Recent';
                        const keyCount = Object.keys(parsed.data).length;
                        backupFileInfo.innerHTML = `<strong>File:</strong> ${escapeHtml(file.name)}<br><strong>Exported:</strong> ${escapeHtml(exportDate)}<br><strong>Items:</strong> ${keyCount} storage items (Playlists, Favorites, Preferences)`;
                    }
                    backupRestoreModal?.classList.add('active');
                } catch (readErr) {
                    console.error('[Backup Read Error]', readErr);
                    showToast('Failed to read backup file: ' + readErr.message, '⚠️');
                }
            };
            reader.readAsText(file);
        });

        confirmReplaceBackupBtn?.addEventListener('click', async () => {
            confirmReplaceBackupBtn.blur();
            if (!pendingBackupPayload || !pendingBackupPayload.data) return;
            try {
                const targetProfId = replaceBackupData(pendingBackupPayload);
                await syncRestoredStateToIndexedDB(targetProfId);
                await requestPersistentStorage();
                showToast('Backup restored successfully! Reloading...', '✅');
                backupRestoreModal?.classList.remove('active');
                setTimeout(() => window.location.reload(), 500);
            } catch (err) {
                console.error('[Backup Replace Error]', err);
                if (err.name === 'QuotaExceededError') {
                    showToast('Storage quota exceeded! Unable to save restored data to browser storage.', '⚠️');
                } else {
                    showToast('Failed to restore backup: ' + (err.message || 'Storage error'), '⚠️');
                }
            }
        });

        confirmMergeBackupBtn?.addEventListener('click', async () => {
            confirmMergeBackupBtn.blur();
            if (!pendingBackupPayload || !pendingBackupPayload.data) return;
            try {
                const targetProfId = mergeBackupData(pendingBackupPayload.data, pendingBackupPayload.activeProfileId || null);
                localStorage.setItem('omonk_last_backup_timestamp', Date.now().toString());
                await syncRestoredStateToIndexedDB(targetProfId);
                await requestPersistentStorage();
                showToast('Backup merged successfully! Reloading...', '✅');
                backupRestoreModal?.classList.remove('active');
                setTimeout(() => window.location.reload(), 500);
            } catch (err) {
                console.error('[Backup Merge Error]', err);
                if (err.name === 'QuotaExceededError') {
                    showToast('Storage quota exceeded! Unable to save merged data to browser storage.', '⚠️');
                } else {
                    showToast('Failed to merge backup: ' + (err.message || 'Storage error'), '⚠️');
                }
            }
        });

        const closeBackupModal = () => {
            backupRestoreModal?.classList.remove('active');
            pendingBackupPayload = null;
            if (importFile) importFile.value = '';
        };

        closeBackupRestoreModalBtn?.addEventListener('click', closeBackupModal);
        cancelBackupRestoreBtn?.addEventListener('click', closeBackupModal);
    }

    // --- Robust Boot Sequence (Guaranteed Home Screen & Feature Availability) ---
    async function bootApp() {
        try {
            const bootUrl = new URL(window.location.href);
            if (bootUrl.searchParams.has('_v') || bootUrl.searchParams.has('_t')) {
                bootUrl.searchParams.delete('_v');
                bootUrl.searchParams.delete('_t');
                const cleaned = bootUrl.searchParams.toString() ? `${getCanonicalBaseUrl()}?${bootUrl.searchParams.toString()}` : getCanonicalBaseUrl();
                window.history.replaceState(window.history.state, document.title, cleaned);
            }
        } catch (e) {}

        try {
            initBackupAndRestore();
            checkBackupStatus();
            requestPersistentStorage();
        } catch (err) {
            console.warn('[Storage/Backup Init]', err);
        }

        try {
            await renderView('home');
        } catch (err) {
            console.error('[Render Home Error]', err);
            throw err;
        }

        if (typeof window.__omonkBootReady === 'function') {
            window.__omonkBootReady();
        }

        try {
            await handleDeepLinkTrack();
        } catch (err) {
            console.warn('[Deep Link Boot Error]', err);
        }
    }
    await bootApp();

    // Pre-seed default track & queue matching reference screenshot
    if (!AudioPlayer.queue || AudioPlayer.queue.length === 0) {
        const defaultQueue = [
            {
                id: 'omonk_default_seed',
                title: "Party Dance Theme",
                artist: "Arrol Corelli",
                album: "Party Dance",
                artwork: "assets/foryou_radar.jpg",
                image: "assets/foryou_radar.jpg",
                duration: 75
            },
            {
                id: 'omonk_q_1',
                title: "It's Time to Dance and Party Cheer",
                artist: "Vandemataram Srinivas, Indian Songs...",
                artwork: "assets/foryou_finds.jpg",
                image: "assets/foryou_finds.jpg",
                duration: 180
            },
            {
                id: 'omonk_q_2',
                title: "Penne..Penne",
                artist: "Yugendran",
                artwork: "assets/foryou_friday.jpg",
                image: "assets/foryou_friday.jpg",
                duration: 210
            },
            {
                id: 'omonk_q_3',
                title: "Assa Assami",
                artist: "Anuradha Sriram",
                artwork: "assets/foryou_mood.jpg",
                image: "assets/foryou_mood.jpg",
                duration: 240
            },
            {
                id: 'omonk_q_4',
                title: "Hukum - Thalaivar Alappara",
                artist: "Anirudh Ravichander",
                artwork: "assets/artists/anirudh.jpg",
                image: "assets/artists/anirudh.jpg",
                duration: 206
            },
            {
                id: 'omonk_q_5',
                title: "Chaleya",
                artist: "Anirudh Ravichander, Arijit Singh",
                artwork: "assets/foryou_tamil50.jpg",
                image: "assets/foryou_tamil50.jpg",
                duration: 200
            },
            {
                id: 'omonk_q_6',
                title: "Badass",
                artist: "Anirudh Ravichander",
                artwork: "assets/foryou_chill.jpg",
                image: "assets/foryou_chill.jpg",
                duration: 229
            },
            {
                id: 'omonk_q_7',
                title: "Arabic Kuthu",
                artist: "Anirudh Ravichander, Jonita Gandhi",
                artwork: "assets/foryou_friday.jpg",
                image: "assets/foryou_friday.jpg",
                duration: 280
            },
            {
                id: 'omonk_q_8',
                title: "Naa Ready",
                artist: "Thalapathy Vijay, Anirudh Ravichander",
                artwork: "assets/foryou_finds.jpg",
                image: "assets/foryou_finds.jpg",
                duration: 248
            },
            {
                id: 'omonk_q_9',
                title: "Vathi Coming",
                artist: "Anirudh Ravichander, Gana Balachandar",
                artwork: "assets/foryou_radar.jpg",
                image: "assets/foryou_radar.jpg",
                duration: 230
            },
            {
                id: 'omonk_q_10',
                title: "Chellamma",
                artist: "Anirudh Ravichander, Jonita Gandhi",
                artwork: "assets/foryou_mood.jpg",
                image: "assets/foryou_mood.jpg",
                duration: 236
            },
            {
                id: 'omonk_q_11',
                title: "Kaavaalaa",
                artist: "Anirudh Ravichander, Shilpa Rao",
                artwork: "assets/foryou_chill.jpg",
                image: "assets/foryou_chill.jpg",
                duration: 191
            },
            {
                id: 'omonk_q_12',
                title: "Marana Mass",
                artist: "Anirudh Ravichander, SPB",
                artwork: "assets/artists/ar_rahman.jpg",
                image: "assets/artists/ar_rahman.jpg",
                duration: 216
            },
            {
                id: 'omonk_q_13',
                title: "Rowdy Baby",
                artist: "Dhanush, Dhee",
                artwork: "assets/foryou_tamil50.jpg",
                image: "assets/foryou_tamil50.jpg",
                duration: 281
            },
            {
                id: 'omonk_q_14',
                title: "Why This Kolaveri Di",
                artist: "Dhanush, Anirudh Ravichander",
                artwork: "assets/artists/anirudh.jpg",
                image: "assets/artists/anirudh.jpg",
                duration: 245
            }
        ];
        AudioPlayer.queue = defaultQueue;
        AudioPlayer.currentIndex = 0;
        AudioPlayer.currentTrack = defaultQueue[0];
    }
    renderSideQueueContent();
    const initialTrack = AudioPlayer.getCurrentTrack() || AudioPlayer.queue?.[AudioPlayer.currentIndex || 0];
    if (initialTrack && AudioPlayer.isPlaying) {
        updateSidePanel(initialTrack);
    } else if (initialTrack && document.getElementById('playerTitle')?.textContent === 'No track playing') {
        const pt = document.getElementById('playerTitle');
        const pa = document.getElementById('playerArtist');
        const pi = document.getElementById('playerArt');
        if (pt) pt.textContent = decodeHtmlEntities(initialTrack.title || 'Ready to play');
        if (pa) pa.textContent = decodeHtmlEntities(initialTrack.artist || 'Select a track');
        if (pi && (initialTrack.artwork || initialTrack.image)) pi.src = sanitizeUrl(initialTrack.artwork || initialTrack.image, 'icon-512.png');
    }
    if (window.innerWidth >= 1200) {
        sidePanel?.classList.remove('collapsed');
        switchSidePanelTab('nowplaying');
    } else {
        sidePanel?.classList.add('collapsed');
    }
    updateSidePanel(initialTrack);

    // ================= MULTI-DEVICE AUTO-REFRESH & LIVE UPDATE SYNC =================
    const CURRENT_APP_VERSION = "9.3.7";
    let latestServerTimestamp = 0;
    let latestRemoteVersion = null;
    let userDismissedUpdateVersion = null;
    try {
        userDismissedUpdateVersion = localStorage.getItem('omonk_dismissed_update');
    } catch (e) {}

    const syncRefreshBtn = document.getElementById('syncRefreshBtn');
    const mobileSyncBtn = document.getElementById('mobileSyncBtn');
    const updateBanner = document.getElementById('updateAvailableBanner');
    const updateNowBtn = document.getElementById('updateNowBtn');
    const dismissUpdateBtn = document.getElementById('dismissUpdateBtn');

    function isSemverNewer(remote, current) {
        if (!remote || !current) return false;
        const rParts = String(remote).replace(/[^0-9.]/g, '').split('.').map(n => parseInt(n, 10) || 0);
        const cParts = String(current).replace(/[^0-9.]/g, '').split('.').map(n => parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(rParts.length, cParts.length); i++) {
            const r = rParts[i] || 0;
            const c = cParts[i] || 0;
            if (r > c) return true;
            if (r < c) return false;
        }
        return false;
    }

    let syncBroadcast = null;
    try {
        if ('BroadcastChannel' in window) {
            syncBroadcast = new BroadcastChannel('lossless_studio_sync');
            syncBroadcast.onmessage = (event) => {
                if (event.data?.version && isSemverNewer(event.data.version, CURRENT_APP_VERSION)) {
                    showUpdateAvailableUI(event.data.version);
                }
            };
        }
    } catch (e) {}

    function showUpdateAvailableUI(remoteVer) {
        if (remoteVer && userDismissedUpdateVersion && !isSemverNewer(remoteVer, userDismissedUpdateVersion)) {
            return;
        }
        if (updateBanner) updateBanner.style.display = 'flex';
        for (const [btn, textId] of [[syncRefreshBtn, 'syncRefreshText'], [mobileSyncBtn, 'mobileSyncText']]) {
            if (btn) {
                btn.classList.add('has-update');
                const txt = document.getElementById(textId);
                if (txt) txt.textContent = 'Update';
            }
        }
    }
    window.showUpdateAvailableUI = showUpdateAvailableUI;

    function hideUpdateUI() {
        if (updateBanner) updateBanner.style.display = 'none';
        for (const [btn, textId] of [[syncRefreshBtn, 'syncRefreshText'], [mobileSyncBtn, 'mobileSyncText']]) {
            if (btn) {
                btn.classList.remove('has-update');
                const txt = document.getElementById(textId);
                if (txt) txt.textContent = 'Sync';
            }
        }
    }

    async function triggerInstantRefresh() {
        hideUpdateUI();
        for (const btn of [syncRefreshBtn, mobileSyncBtn]) {
            if (btn) {
                btn.innerHTML = '<span>⏳ Syncing...</span>';
                btn.disabled = true;
            }
        }
        showToast('Refreshing app state & clearing cache...', '🔄');

        try {
            if (latestRemoteVersion) {
                localStorage.setItem('omonk_dismissed_update', latestRemoteVersion);
            }
        } catch (e) {}

        // 1. Kick off live Spotify charts sync (<500ms)
        try {
            const lang = 'all';
            await fetch(`${API_PREFIX}/api/sync-charts?lang=${lang}&timeframe=all&_t=${Date.now()}`);
        } catch (e) {}

        // 2. Clear all Service Worker caches and update registrations cleanly
        try {
            if ('caches' in window) {
                const keys = await caches.keys();
                await Promise.all(keys.map(k => caches.delete(k)));
            }
            if ('serviceWorker' in navigator) {
                const regs = await navigator.serviceWorker.getRegistrations();
                for (const reg of regs) {
                    if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                    await reg.update().catch(() => {});
                }
            }
        } catch (e) {}

        // 3. Clear session storage
        try {
            sessionStorage.clear();
        } catch (e) {}

        for (const btn of [syncRefreshBtn, mobileSyncBtn]) {
            if (btn) btn.innerHTML = '<span>✅ Synced!</span>';
        }
        showToast('App refreshed successfully!', '✅');

        try {
            syncBroadcast?.postMessage({ type: 'APP_UPDATED', timestamp: Date.now() });
        } catch (e) {}

        // 4. Reload cleanly to canonical base URL
        setTimeout(() => {
            window.location.replace(getCanonicalBaseUrl());
        }, 400);
    }

    function handleSyncButtonClick(btn, iconId, textId) {
        const isAudioPlayingNow = Boolean(
            typeof AudioPlayer !== 'undefined' &&
            (AudioPlayer.isPlaying || (AudioPlayer.audio && !AudioPlayer.audio.paused))
        );
        if (btn?.classList.contains('has-update') && !isAudioPlayingNow) {
            triggerInstantRefresh();
            return;
        }
        const activeViewChartLang = (currentView === 'hits' || currentView === 'daily-hits' || currentView === 'weekly-hits' || currentView === 'monthly-hits' || currentView === 'home')
            ? (currentChartLang || 'all')
            : getActiveLanguage();
        performManualChartSync({
            timeframe: 'all',
            lang: activeViewChartLang,
            buttonEl: btn,
            loadingHtml: '<span>⏳ Syncing...</span>',
            restoreHtml: `<span id="${iconId}">🔄</span><span id="${textId}">${btn?.classList.contains('has-update') ? 'Update' : 'Sync'}</span>`
        });
    }

    syncRefreshBtn?.addEventListener('click', () => handleSyncButtonClick(syncRefreshBtn, 'syncRefreshIcon', 'syncRefreshText'));
    mobileSyncBtn?.addEventListener('click', () => handleSyncButtonClick(mobileSyncBtn, 'mobileSyncIcon', 'mobileSyncText'));

    updateNowBtn?.addEventListener('click', () => {
        triggerInstantRefresh();
    });

    dismissUpdateBtn?.addEventListener('click', () => {
        hideUpdateUI();
        if (latestRemoteVersion) {
            userDismissedUpdateVersion = latestRemoteVersion;
            try {
                localStorage.setItem('omonk_dismissed_update', latestRemoteVersion);
            } catch (e) {}
        }
    });

    async function checkForStudioUpdates() {
        try {
            let res = await fetch(`version.json?_t=${Date.now()}`).catch(() => null);
            if (!res || !res.ok) {
                res = await fetch(`${API_PREFIX}/api/version?_t=${Date.now()}`).catch(() => null);
            }
            if (res && res.ok) {
                const data = await res.json();
                latestRemoteVersion = data.version || null;
                const isNewer = data.version && isSemverNewer(data.version, CURRENT_APP_VERSION);
                const isDismissed = userDismissedUpdateVersion && !isSemverNewer(data.version, userDismissedUpdateVersion);

                if (isNewer && !isDismissed) {
                    console.log(`[Update Available]: Current ${CURRENT_APP_VERSION} -> Remote ${data.version}`);
                    showUpdateAvailableUI(data.version);
                } else {
                    hideUpdateUI();
                }
            }
        } catch (e) {}
    }

    // Run check immediately on load, and periodic poll while visible
    checkForStudioUpdates();
    setInterval(() => {
        if (!document.hidden) checkForStudioUpdates();
    }, 30000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) checkForStudioUpdates();
    });
});
