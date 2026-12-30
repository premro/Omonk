'use strict';

const security = require('./security');
const chartStorage = require('./chartStorage');
const pianoEngine = require('./pianoEngine');
const podcastsEngine = require('./podcastsEngine');
const lyricsEngine = require('./lyricsEngine');
const importEngine = require('./importEngine');
const resolveEngine = require('./resolveEngine');
const vibeEngineServer = require('./vibeEngineServer');

const https = require('https');
const http = require('http');

const UPSTREAM_HOST = 'backend.listenfree.in';
const searchEngine = require('./searchEngine');
const chartsData = require('./chartsData.json');
let weeklyCache = {};
try {
    weeklyCache = require('./weekly_cache.json');
} catch (e) {}
let podcastsData = {};
try { podcastsData = require('./verified_podcasts.json'); } catch(e){}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SYNC_RETRY_COOLDOWN_MS = 15 * 60 * 1000;
let LAST_CHART_SYNC_AT = 0;
let LAST_CHART_SYNC_ATTEMPT_AT = 0;
const LAST_CHART_SYNC_MAP = new Map();
const LAST_CHART_ATTEMPT_MAP = new Map();
const activeChartSyncPromises = new Map();
let chartsHydratedFromStorage = false;
let chartsHydrationPromise = null;

// Per-IP rate limiters & LRU caches
const streamRateLimiter = new security.RateLimiter({ windowMs: 60 * 1000, max: 140 });
const syncRateLimiter = new security.RateLimiter({ windowMs: 60 * 1000, max: 8 });
const writeRateLimiter = new security.RateLimiter({ windowMs: 60 * 1000, max: 30 });
const suggestCache = new Map();
const SUGGEST_CACHE_TTL_MS = 5 * 60 * 1000;

function isPrivateOrBlockedIp(ip) {
    return security.isPrivateOrBlockedIp(ip);
}

function isSafeExternalHttpUrl(rawUrl) {
    return security.isSafeExternalHttpUrl(rawUrl, { allowHttp: true });
}

function decodeHtmlEntities(str) {
    if (typeof str !== 'string' || !str.includes('&')) return str || '';
    const map = {
        '&amp;': '&',
        '&lt;': '<',
        '&gt;': '>',
        '&quot;': '"',
        '&#39;': "'",
        '&#039;': "'",
        '&apos;': "'",
        '&nbsp;': ' '
    };
    return str
        .replace(/&(amp|lt|gt|quot|apos|nbsp|#0*39);/gi, (m) => map[m.toLowerCase()] || map[m] || m)
        .replace(/&#(\d+);/g, (_, code) => {
            const n = parseInt(code, 10);
            return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : _;
        })
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
            const n = parseInt(hex, 16);
            return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : _;
        });
}

function normalizeChartsTrackQuality(track) {
    if (!track || typeof track !== 'object') return track;
    return {
        ...track,
        quality: chartStorage.inferTruthfulQualityFromUrl(track.streamUrl || track.url, track.quality),
        bitrate: chartStorage.inferTruthfulBitrateFromUrl(track.streamUrl || track.url, track.bitrate)
    };
}

// Normalize bundled charts on boot so legacy labels never report fake FLAC
(function normalizeBundledChartsOnBoot() {
    if (!chartsData || !chartsData.charts) return;
    for (const lang of Object.keys(chartsData.charts)) {
        for (const tf of Object.keys(chartsData.charts[lang] || {})) {
            if (Array.isArray(chartsData.charts[lang][tf])) {
                chartsData.charts[lang][tf] = chartsData.charts[lang][tf].map(normalizeChartsTrackQuality);
            }
        }
    }
})();

async function ensureChartsHydrated() {
    if (chartsHydratedFromStorage) return;
    if (chartsHydrationPromise) return chartsHydrationPromise;
    chartsHydrationPromise = (async () => {
        try {
            const parsed = await chartStorage.readChartsSnapshot(null);
            if (parsed && parsed.charts && typeof parsed.charts === 'object') {
                for (const lang of Object.keys(parsed.charts)) {
                    if (!chartsData.charts[lang]) chartsData.charts[lang] = {};
                    for (const tf of Object.keys(parsed.charts[lang] || {})) {
                        const list = parsed.charts[lang][tf];
                        if (Array.isArray(list) && list.length > 0) {
                            chartsData.charts[lang][tf] = list.map(normalizeChartsTrackQuality);
                        }
                    }
                }
            }
            if (typeof parsed?._lastSyncAt === 'number' && parsed._lastSyncAt > 0) {
                LAST_CHART_SYNC_AT = Math.max(LAST_CHART_SYNC_AT, parsed._lastSyncAt);
            }
            if (parsed?._syncMap && typeof parsed._syncMap === 'object') {
                for (const [k, ts] of Object.entries(parsed._syncMap)) {
                    if (typeof ts === 'number' && ts > 0) LAST_CHART_SYNC_MAP.set(k, ts);
                }
            }
        } catch (e) {}
        chartsHydratedFromStorage = true;
    })();
    try {
        await chartsHydrationPromise;
    } finally {
        chartsHydrationPromise = null;
    }
}

void ensureChartsHydrated();

/**
 * Yumi Hi-Fi Music Engine - Advanced I/O Function
 * 100% Stateless Proxy for Search, Stream, Lyrics, and Playlist Resolution.
 * Zero storage consumption on Catalyst - all user data is stored device-locally.
 * Developed with ❤️ by Prem
 */

// -------------------------------------------------------------
// SPOTIFY TRENDING CHARTS (ZERO-AUTH, 12H CACHE, NO ADS)
// -------------------------------------------------------------
const TRENDING_CACHE = {};
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const SPOTIFY_TIMEFRAME_PLAYLIST_MAP = {
    'tamil': {
        'daily': '37i9dQZF1DX1i3hvzHpcQV',
        'weekly': '37i9dQZF1DX1i3hvzHpcQV',
        'monthly': '37i9dQZF1DX1i3hvzHpcQV'
    },
    'telugu': {
        'daily': '37i9dQZF1DX6XE7HRLM75P',
        'weekly': '37i9dQZF1DX6XE7HRLM75P',
        'monthly': '37i9dQZF1DX6XE7HRLM75P'
    },
    'hindi': {
        'daily': '37i9dQZF1DX0XUfTFmNBRM',
        'weekly': '37i9dQZF1DXd8cOUiye1o2',
        'monthly': '37i9dQZEVXbLZ52XmnySJg'
    },
    'malayalam': {
        'daily': '37i9dQZF1DX688wU47emR9',
        'weekly': '37i9dQZF1DX688wU47emR9',
        'monthly': '37i9dQZF1DX688wU47emR9'
    },
    'kannada': {
        'daily': '37i9dQZF1DX1ahAlaaz0ZE',
        'weekly': '37i9dQZF1DX1ahAlaaz0ZE',
        'monthly': '37i9dQZF1DX1ahAlaaz0ZE'
    },
    'punjabi': {
        'daily': '37i9dQZF1DX5cZuAHLNjGz',
        'weekly': '37i9dQZF1DX5cZuAHLNjGz',
        'monthly': '37i9dQZF1DX5cZuAHLNjGz'
    },
    'english': {
        'daily': '37i9dQZF1DXcBWIGoYBM5M',
        'weekly': '37i9dQZF1DX4JAvHpjipBk',
        'monthly': '37i9dQZF1DXcBWIGoYBM5M'
    },
    'global': {
        'daily': '37i9dQZEVXbMDoHDwVN2tF',
        'weekly': '37i9dQZF1DX2L0iB23Enbq',
        'monthly': '37i9dQZF1DXcBWIGoYBM5M'
    },
    'spanish': {
        'daily': '37i9dQZF1DX10zKzsJ2jva',
        'weekly': '37i9dQZF1DX10zKzsJ2jva',
        'monthly': '37i9dQZF1DX10zKzsJ2jva'
    },
    'kpop': {
        'daily': '37i9dQZF1DX9tPFwDMOaN1',
        'weekly': '37i9dQZF1DX9tPFwDMOaN1',
        'monthly': '37i9dQZF1DX9tPFwDMOaN1'
    },
    'japanese': {
        'daily': '37i9dQZEVXbKXQ4mDTEBXq',
        'weekly': '37i9dQZEVXbKXQ4mDTEBXq',
        'monthly': '37i9dQZEVXbKXQ4mDTEBXq'
    },
    'french': {
        'daily': '37i9dQZEVXbIPWwFssbupI',
        'weekly': '37i9dQZEVXbIPWwFssbupI',
        'monthly': '37i9dQZEVXbIPWwFssbupI'
    }
};

const SAAVN_WEEKLY_PLAYLIST_MAP = {
    'tamil': '1134651042',
    'telugu': '1134643225',
    'hindi': '1134543272',
    'malayalam': '1134705865',
    'kannada': '1134591169',
    'punjabi': '1134543511',
    'english': '1134595537'
};

const APPLE_RSS_COUNTRY_MAP = {
    'english': 'us',
    'global': 'gb',
    'kpop': 'kr',
    'japanese': 'jp',
    'french': 'fr',
    'spanish': 'mx'
};

const CHART_PLAYLIST_MAP = {
    'tamil': '37i9dQZF1DX1i3hvzHpcQV',      // Hot Hits Tamil (Radhimaa, One Name, Putaapu Gang...)
    'telugu': '37i9dQZF1DX6XE7HRLM75P',     // Hot Hits Telugu
    'hindi': '37i9dQZF1DX0XUfTFmNBRM',      // Hot Hits Hindi
    'malayalam': '37i9dQZF1DX688wU47emR9',  // Hot Hits Malayalam
    'kannada': '37i9dQZF1DX1ahAlaaz0ZE',    // Hot Hits Kannada
    'punjabi': '37i9dQZF1DX5cZuAHLNjGz',    // Hot Hits Punjabi
    'english': '37i9dQZF1DXcBWIGoYBM5M',    // Today's Top Hits
    'global': '37i9dQZEVXbMDoHDwVN2tF',     // Top 50 Global
    'spanish': '37i9dQZF1DX10zKzsJ2jva',    // Viva Latino
    'kpop': '37i9dQZF1DX9tPFwDMOaN1',       // K-Pop ON!
    'japanese': '37i9dQZEVXbKXQ4mDTEBXq',   // Top 50 Japan
    'french': '37i9dQZEVXbIPWwFssbupI',     // Top 50 France
    'viral-in': '37i9dQZF1DX2L0iB23Enbq',    // Viral Hits India / South Asia
    'regional-in': '37i9dQZEVXbLZ52XmnySJg', // Top 50 India
    'top-in': '37i9dQZEVXbLZ52XmnySJg',      // Top 50 India
    'viral-global': '37i9dQZF1DX2L0iB23Enbq',// Viral Hits Global
    'top-global': '37i9dQZEVXbMDoHDwVN2tF'   // Top 50 Global
};

async function fetchHttps(url, timeoutMs = 7000) {
    const res = await security.safeRequestRaw(url, {
        method: 'GET',
        timeoutMs,
        maxRedirects: 3,
        maxBytes: 4 * 1024 * 1024,
        allowHttp: false,
        allowedHosts: ['open.spotify.com', 'www.jiosaavn.com', 'rss.marketingtools.apple.com'],
        headers: {
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
        }
    });
    return { status: res.statusCode, body: res.body.toString('utf8') };
}

async function getAlbumArtForTrack(uri) {
    try {
        const res = await fetchHttps(`https://open.spotify.com/oembed?url=${encodeURIComponent(uri)}`);
        if (res.status === 200) {
            const parsed = JSON.parse(res.body);
            return parsed.thumbnail_url || null;
        }
    } catch (e) {}
    return null;
}

function formatDuration(ms) {
    if (!ms) return '0:00';
    const totalSecs = Math.floor(ms / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

async function handleSpotifyTrending(chartKey, res) {
    const key = (chartKey || 'top-in').toLowerCase().trim();
    const now = Date.now();
    const cached = TRENDING_CACHE[key];

    // 1. Check in-memory cache with 12-hour TTL
    if (cached && cached.data && (now - cached.timestamp < CACHE_TTL_MS)) {
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'X-Cache': 'HIT',
            'X-Cache-Expires-In': Math.round((CACHE_TTL_MS - (now - cached.timestamp)) / 1000) + 's'
        });
        res.end(JSON.stringify({
            success: true,
            chart: key,
            chartTitle: cached.chartTitle,
            count: cached.data.length,
            cached: true,
            timestamp: cached.timestamp,
            tracks: cached.data
        }));
        return;
    }

    // 2. Fetch fresh tracks from Spotify Public Embed
    try {
        const pid = CHART_PLAYLIST_MAP[key] || CHART_PLAYLIST_MAP['top-in'];
        const embedUrl = `https://open.spotify.com/embed/playlist/${pid}`;
        const embedRes = await fetchHttps(embedUrl);

        const match = embedRes.body.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/);
        if (!match) {
            throw new Error('Spotify public embed script unavailable');
        }

        const nextData = JSON.parse(match[1]);
        const entity = nextData?.props?.pageProps?.state?.data?.entity;
        const trackList = entity?.trackList || [];

        if (!Array.isArray(trackList) || trackList.length === 0) {
            throw new Error('No tracks found in public embed');
        }

        const chartTitle = entity?.title || entity?.name || 'Spotify Trending';
        const defaultCover = entity?.coverArt?.sources?.[0]?.url || 'https://charts-images.scdn.co/assets/locale_en/regional/daily/region_in_default.jpg';

        // Extract and normalize track data
        const normalized = trackList.map((t, idx) => {
            const uri = t.uri || '';
            const trackId = uri.replace('spotify:track:', '');
            const artists = decodeHtmlEntities((t.subtitle || 'Unknown Artist').replace(/\u00a0/g, ' '));
            return {
                rank: idx + 1,
                title: decodeHtmlEntities(t.title || 'Unknown Title'),
                artist: artists,
                albumArt: defaultCover,
                trackId: trackId,
                uri: uri || `spotify:track:${trackId}`,
                durationMs: t.duration || 0,
                durationFormatted: formatDuration(t.duration || 0),
                previewUrl: t.audioPreview?.url || null
            };
        });

        // Concurrently resolve real high-res album covers for top tracks using oEmbed
        const topCoverTasks = normalized.slice(0, 15).map(async (t) => {
            if (t.uri) {
                const cover = await getAlbumArtForTrack(t.uri);
                if (cover) t.albumArt = cover;
            }
        });
        await Promise.allSettled(topCoverTasks);

        // Attach verified 320kbps streamUrls from chartsData for instant playback
        try {
            const allTracks = [];
            for (const l in (chartsData.charts || {})) {
                for (const cType of ['daily', 'weekly', 'monthly']) {
                    allTracks.push(...(chartsData.charts[l][cType] || []));
                }
            }
            for (const t of normalized) {
                const normT = (t.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                const m = allTracks.find(k => {
                    const normK = (k.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                    return normT && normK && (normT.includes(normK) || normK.includes(normT));
                });
                if (m && m.streamUrl) {
                    t.streamUrl = m.streamUrl;
                    if (m.artwork) t.artwork = m.artwork;
                    if (m.album) t.album = m.album;
                }
            }
        } catch(e) {}

        // Store into cache with 12h TTL
        TRENDING_CACHE[key] = {
            data: normalized,
            chartTitle: chartTitle,
            timestamp: now
        };

        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'X-Cache': 'MISS'
        });
        res.end(JSON.stringify({
            success: true,
            chart: key,
            chartTitle: chartTitle,
            count: normalized.length,
            cached: false,
            timestamp: now,
            tracks: normalized
        }));
    } catch (err) {
        // Fallback: If remote request failed or was rate-limited, safely return cached data if available
        if (cached && cached.data) {
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'X-Cache': 'STALE-FALLBACK'
            });
            res.end(JSON.stringify({
                success: true,
                chart: key,
                chartTitle: cached.chartTitle,
                count: cached.data.length,
                cached: true,
                stale: true,
                error: err.message,
                tracks: cached.data
            }));
            return;
        }

        res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({
            success: false,
            error: security.safeErrorMessage(err, 'Failed to fetch public Spotify charts')
        }));
    }
}


function parseTimestampToSeconds(ts) {
    if (!ts) return 0;
    const parts = ts.trim().split(':').map(Number);
    if (parts.length === 3) {
        return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
    } else if (parts.length === 2) {
        return (parts[0] || 0) * 60 + (parts[1] || 0);
    }
    return 0;
}

async function resolveYouTubeTracks(inputUrl) {
    const norm = importEngine.normalizeYouTubeInputUrl(inputUrl);
    if (!norm.valid || (!norm.videoId && !norm.playlistId)) {
        return { success: false, error: 'Invalid YouTube URL' };
    }
    const videoId = norm.videoId;
    const playlistId = norm.playlistId;

    const targetUrl = playlistId && !videoId
        ? `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`
        : `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

    try {
        const res = await security.safeRequestRaw(targetUrl, {
            method: 'GET',
            timeoutMs: 8000,
            maxRedirects: 3,
            maxBytes: 6 * 1024 * 1024,
            allowHttp: false,
            allowedHosts: ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'],
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });
        const body = res.body ? res.body.toString('utf8') : '';
                let title = '';
                const tm = body.match(/<title>(.*?)(?: - YouTube)?<\/title>/i);
                if (tm) {
                    title = tm[1].replace(/ - YouTube/i, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
                }

                const cover = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';
                const tracks = [];
                let ytData = null;

                const dm = body.match(/ytInitialData\s*=\s*({.+?});<\/script>/);
                if (dm) {
                    try {
                        ytData = JSON.parse(dm[1]);
                    } catch (e) {}
                }

                // Detect Primary Artist from title
                let primaryArtist = '';
                const artistRegex = /\b(ilayaraja|ilayaraaja|ilaiyaraaja|a\.?\s*r\.?\s*rahman|anirudh|anirudh\s*ravichander|harris\s*jayaraj|yuvan\s*shankar\s*raja|yuvan|spb|s\.\s*p\.\s*balasubrahmanyam|chitra|k\.\s*s\.\s*chithra|janaki|s\.\s*janaki|yesudas|k\.\s*j\.\s*yesudas|vidyasagar|devi\s*sri\s*prasad|dsp|thaman|thaman\s*s|arijit\s*singh|arijit|shreya\s*ghoshal|sid\s*sriram|santhosh\s*narayanan|g\.?\s*v\.?\s*prakash|hiphop\s*tamizha|d\.?\s*imman|taylor\s*swift|billie\s*eilish|bad\s*bunny|the\s*weeknd)\b/i;
                const am = title.match(artistRegex);
                if (am) {
                    primaryArtist = am[1].trim();
                }

                function cleanTrackTitle(raw) {
                    return raw
                        .replace(/^\s*\d+[\.\-\)]\s*/, '')
                        .replace(/\s*[-–—]\s*(?:audio|video|lyrical|official|hd|4k|1080p|full\s*song|remastered).*$/i, '')
                        .trim();
                }

                // 1. Playlist items
                if (playlistId && ytData) {
                    function findPlaylistVideos(obj) {
                        let list = [];
                        if (obj && typeof obj === 'object') {
                            if (obj.playlistVideoRenderer) list.push(obj.playlistVideoRenderer);
                            for (const k of Object.keys(obj)) {
                                list = list.concat(findPlaylistVideos(obj[k]));
                            }
                        }
                        return list;
                    }
                    const plVideos = findPlaylistVideos(ytData);
                    for (const pv of plVideos) {
                        const pvTitle = pv.title?.simpleText || pv.title?.runs?.[0]?.text;
                        const pvArtist = pv.shortBylineText?.runs?.[0]?.text || primaryArtist || 'YouTube';
                        const pvDur = parseInt(pv.lengthSeconds || '210', 10);
                        const pvThumb = pv.thumbnail?.thumbnails?.[pv.thumbnail.thumbnails.length - 1]?.url || cover;
                        if (pvTitle && !pvTitle.includes('[Private video]') && !pvTitle.includes('[Deleted video]')) {
                            tracks.push({
                                title: cleanTrackTitle(pvTitle),
                                artist: pvArtist,
                                duration: pvDur,
                                artwork: pvThumb
                            });
                        }
                    }
                }

                // 2. Structured Chapters (macroMarkersListItemRenderer / chapterRenderer)
                if (tracks.length === 0 && ytData) {
                    function findMarkers(obj) {
                        let markers = [];
                        if (obj && typeof obj === 'object') {
                            if (obj.macroMarkersListItemRenderer) markers.push(obj.macroMarkersListItemRenderer);
                            if (obj.chapterRenderer) markers.push(obj.chapterRenderer);
                            for (const k of Object.keys(obj)) {
                                markers = markers.concat(findMarkers(obj[k]));
                            }
                        }
                        return markers;
                    }
                    const markers = findMarkers(ytData);
                    const seenChapters = new Set();
                    for (const m of markers) {
                        const cTitle = m.title?.simpleText || m.title?.runs?.[0]?.text;
                        if (cTitle && !seenChapters.has(cTitle.toLowerCase().trim())) {
                            seenChapters.add(cTitle.toLowerCase().trim());
                            const timeStr = m.timeDescription?.simpleText || m.timeDescription?.runs?.[0]?.text || '0:00';
                            const sec = m.onTap?.watchEndpoint?.startTimeSeconds ?? parseTimestampToSeconds(timeStr);
                            const endMs = parseInt(m.repeatButton?.toggleButtonRenderer?.defaultServiceEndpoint?.repeatChapterCommand?.endTimeMs || '0', 10);
                            const dur = endMs > 0 ? Math.round((endMs - sec * 1000) / 1000) : 240;
                            const art = m.thumbnail?.thumbnails?.[m.thumbnail.thumbnails.length - 1]?.url || cover;

                            let trackTitle = cleanTrackTitle(cTitle);
                            let trackArtist = primaryArtist || 'Ilayaraaja';

                            if (trackTitle.includes(' - ') || trackTitle.includes(' | ')) {
                                const parts = trackTitle.split(/\s*[-|]\s*/);
                                const right = parts[1].trim();
                                if (!/version|solo|male|female|duet|remix|sad|bit|dialogue|bgm|track|flute|instrumental/i.test(right)) {
                                    trackTitle = parts[0].trim();
                                    trackArtist = right;
                                }
                            }

                            tracks.push({
                                title: trackTitle,
                                artist: trackArtist,
                                duration: dur,
                                artwork: art,
                                startTime: sec
                            });
                        }
                    }
                }

                // 3. Description Timestamp Parsing
                if (tracks.length === 0 && ytData) {
                    function findDesc(obj) {
                        if (!obj || typeof obj !== 'object') return '';
                        if (obj.attributedDescription?.content) return obj.attributedDescription.content;
                        if (typeof obj.description?.simpleText === 'string') return obj.description.simpleText;
                        for (const k of Object.keys(obj)) {
                            const r = findDesc(obj[k]);
                            if (r) return r;
                        }
                        return '';
                    }
                    const desc = findDesc(ytData);
                    if (desc) {
                        const lines = desc.split('\n');
                        const timeRegexPrefix = /^(?:track\s*\d+[\.\-\:]\s*)?(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:\.]*\s*(.+)$/i;
                        const timeRegexSuffix = /^(.+?)\s*[-–—:\.]*\s*(\d{1,2}:\d{2}(?::\d{2})?)$/i;
                        const parsedTs = [];

                        for (const line of lines) {
                            const l = line.trim();
                            if (!l || /subscribe|facebook|twitter|instagram|whatsapp|spotify|apple|label|copyright|©|http/i.test(l)) continue;
                            let timeStr = '', name = '';
                            const mPre = l.match(timeRegexPrefix);
                            if (mPre) {
                                timeStr = mPre[1];
                                name = mPre[2];
                            } else {
                                const mSuf = l.match(timeRegexSuffix);
                                if (mSuf) {
                                    name = mSuf[1];
                                    timeStr = mSuf[2];
                                }
                            }

                            if (timeStr && name) {
                                let cName = cleanTrackTitle(name);
                                let trackArtist = primaryArtist || 'Ilayaraaja';
                                if (cName.includes(' - ') || cName.includes(' | ')) {
                                    const parts = cName.split(/\s*[-|]\s*/);
                                    const right = parts[1].trim();
                                    if (!/version|solo|male|female|duet|remix|sad|bit|dialogue|bgm|track|flute|instrumental/i.test(right)) {
                                        cName = parts[0].trim();
                                        trackArtist = right;
                                    }
                                }
                                if (cName.length >= 2) {
                                    parsedTs.push({
                                        title: cName,
                                        artist: trackArtist,
                                        startTime: parseTimestampToSeconds(timeStr),
                                        artwork: cover
                                    });
                                }
                            }
                        }

                        for (let i = 0; i < parsedTs.length; i++) {
                            const dur = (i < parsedTs.length - 1) ? Math.max(30, parsedTs[i+1].startTime - parsedTs[i].startTime) : 240;
                            parsedTs[i].duration = dur;
                            tracks.push(parsedTs[i]);
                        }
                    }
                }

                // 4. Music Licensing Cards
                if (tracks.length === 0 && ytData) {
                    function findCards(obj) {
                        let cards = [];
                        if (obj && typeof obj === 'object') {
                            if (obj.videoAttributeViewModel) cards.push(obj.videoAttributeViewModel);
                            for (const k of Object.keys(obj)) {
                                cards = cards.concat(findCards(obj[k]));
                            }
                        }
                        return cards;
                    }
                    const cards = findCards(ytData);
                    for (const c of cards) {
                        const tTitle = c.title || '';
                        const tArtist = c.subtitle || primaryArtist || 'Unknown Artist';
                        if (tTitle && !tracks.some(t => t.title.toLowerCase() === tTitle.toLowerCase())) {
                            tracks.push({
                                title: cleanTrackTitle(tTitle),
                                artist: tArtist,
                                duration: 210,
                                artwork: cover
                            });
                        }
                    }
                }

                // 5. Fallback Single Track
                if (tracks.length === 0 && title) {
                    const cleanTitle = title
                        .replace(/#\S+/g, '')
                        .replace(/\b(official\s*(music)?\s*video|video\s*song|full\s*video|lyrical\s*video|audio\s*song|jukebox|4k|hd|1080p|full\s*album|remastered|status|shorts)\b/gi, '')
                        .trim();
                    const parts = cleanTitle.split(/[-–—|:]/).map(s => s.trim()).filter(Boolean);
                    if (parts.length >= 2) {
                        tracks.push({ title: parts[1] || parts[0], artist: parts[0] || primaryArtist || '', duration: 210, artwork: cover });
                    } else if (cleanTitle) {
                        tracks.push({ title: cleanTitle, artist: primaryArtist || '', duration: 210, artwork: cover });
                    }
                }

                return {
                    success: true,
                    platform: 'YouTube',
                    title: title || 'YouTube Video',
                    cover,
                    tracks,
                    count: tracks.length
                };
    } catch (e) {
        return { success: false, error: security.safeErrorMessage(e, 'YouTube extraction failed') };
    }
}

module.exports = async (req, res) => {
    // CORS & baseline security headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Cron-Secret');
    security.applySecurityHeaders(res);
    await ensureChartsHydrated();

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    try {
        const u = new URL(req.url, 'http://localhost');
        let pathname = u.pathname || '';

        // Extract route from Vercel rewrite or proxy headers
        if (u.searchParams.has('__path')) {
            const rawParam = u.searchParams.get('__path');
            pathname = '/api/' + rawParam.replace(/^\/?api\/?/, '');
        } else if (req.headers && req.headers['x-matched-path']) {
            try {
                pathname = new URL(req.headers['x-matched-path'], 'http://localhost').pathname;
            } catch (e) {
                pathname = (req.headers['x-matched-path'] || '').split('?')[0];
            }
        } else if (req.headers && req.headers['x-invoke-path']) {
            pathname = (req.headers['x-invoke-path'] || '').split('?')[0];
        } else if (req.headers && req.headers['x-forwarded-uri']) {
            pathname = (req.headers['x-forwarded-uri'] || '').split('?')[0];
        } else if (req.query && req.query.path) {
            pathname = '/api/' + (Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path);
        }

        pathname = pathname.replace(/^\/server\/music_api/, '');
        pathname = pathname.replace(/^\/music_api/, '');
        if (pathname === '/api/index.js' || pathname === '/api/index') {
            pathname = '/api';
        }

        // 0. Piano Roll & Transcription Notes (GET/POST /api/piano/notes)
        if (pathname === '/api/piano/notes' || pathname === '/piano/notes' || pathname === '/api/transcribe') {
            const trackId = u.searchParams.get('track_id') || u.searchParams.get('trackId') || u.searchParams.get('id') || '';
            const duration = u.searchParams.get('duration') || '180';
            const title = u.searchParams.get('title') || '';
            const artist = u.searchParams.get('artist') || '';

            if (req.method === 'POST') {
                const ip = security.getClientIp(req);
                if (!writeRateLimiter.allow(`piano:${ip}`)) {
                    res.writeHead(429, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: 'Rate limit exceeded. Try again shortly.' }));
                    return;
                }
                if (process.env.PIANO_ADMIN_SECRET && !security.isAuthorizedWithEnv(req, ['PIANO_ADMIN_SECRET']).authorized) {
                    res.writeHead(401, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: 'Unauthorized transcription write' }));
                    return;
                }
                try {
                    const payload = await security.readJsonBody(req, 128 * 1024);
                    const targetId = payload.trackId || trackId;
                    pianoEngine.savePianoNotes(targetId, payload);
                    res.writeHead(200, {
                        'Content-Type': 'application/json',
                        'Access-Control-Allow-Origin': '*'
                    });
                    res.end(JSON.stringify({ success: true, cached: true }));
                } catch (e) {
                    const status = e.statusCode || 400;
                    res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: e.statusCode ? e.message : security.safeErrorMessage(e, 'Invalid piano notes payload') }));
                }
                return;
            }

            const data = pianoEngine.getPianoNotes(trackId, { duration, title, artist });
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'public, max-age=86400, immutable'
            });
            res.end(JSON.stringify(data));
            return;
        }

        // 1. Languages
        if (pathname === '/api/languages' || pathname === '/languages') {
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'public, max-age=86400'
            });
            res.end(JSON.stringify({
                success: true,
                languages: chartsData.languages || []
            }));
            return;
        }

        // 0. Sync Charts Endpoint (Daily, Weekly, Monthly across all languages via Spotify + JioSaavn + Apple Music RSS)
        const persistChartsSnapshot = async () => {
            return chartStorage.persistChartsSnapshot(
                chartsData,
                LAST_CHART_SYNC_AT,
                LAST_CHART_SYNC_MAP
            );
        };

        const saavnPlaylistCache = new Map();
        const fetchSaavnChartPlaylist = async (lang) => {
            const listId = SAAVN_WEEKLY_PLAYLIST_MAP[lang];
            if (!listId) return [];
            if (saavnPlaylistCache.has(listId)) return saavnPlaylistCache.get(listId);
            try {
                const res = await fetchHttps(`https://www.jiosaavn.com/api.php?__call=playlist.getDetails&listid=${listId}&_format=json&_marker=0&ctx=web6dot0`, 7000);
                if (res.status !== 200) return [];
                const parsed = JSON.parse(res.body);
                const songs = Array.isArray(parsed?.songs) ? parsed.songs : [];
                const normalized = songs.map((s, idx) => {
                    const rawArt = String(s.image || '').replace('150x150', '500x500').replace('50x50', '500x500');
                    const artistNames = decodeHtmlEntities(
                        s.primary_artists ||
                        s.more_info?.artistMap?.primary_artists?.map(a => a.name).join(', ') ||
                        s.singers ||
                        'Unknown Artist'
                    ).replace(/\u00a0/g, ' ');
                    return {
                        id: s.id || `saavn_${lang}_wk_${idx + 1}`,
                        rank: idx + 1,
                        title: decodeHtmlEntities(s.song || s.title || 'Unknown Title').trim(),
                        artist: artistNames,
                        album: decodeHtmlEntities(s.album || parsed.listname || 'Weekly Top Hits'),
                        duration: parseInt(s.duration || '210', 10) || 210,
                        artwork: rawArt || 'assets/foryou_radar.jpg',
                        streamUrl: '',
                        language: lang,
                        quality: '320 kbps AAC (Resolved on Play)',
                        bitrate: '320 kbps AAC',
                        source: 'JioSaavn Weekly Charts'
                    };
                }).filter(t => t.title && t.title !== 'Unknown Title');
                saavnPlaylistCache.set(listId, normalized);
                return normalized;
            } catch (err) {
                console.warn(`[sync-charts] Saavn chart fetch warning for ${lang}:`, err.message);
                return [];
            }
        };

        const fetchAppleRssChart = async (lang, tf = 'weekly') => {
            const cc = APPLE_RSS_COUNTRY_MAP[lang];
            if (!cc) return [];
            try {
                const res = await fetchHttps(`https://rss.marketingtools.apple.com/api/v2/${cc}/music/most-played/35/songs.json`, 7000);
                if (res.status !== 200) return [];
                const parsed = JSON.parse(res.body);
                const list = Array.isArray(parsed?.feed?.results) ? parsed.feed.results : [];
                return list.map((item, idx) => ({
                    id: `am_${lang}_${tf}_${item.id || idx + 1}`,
                    rank: idx + 1,
                    title: decodeHtmlEntities(item.name || 'Unknown Title').trim(),
                    artist: decodeHtmlEntities(item.artistName || 'Unknown Artist'),
                    album: decodeHtmlEntities(item.collectionName || `Apple Music ${lang.toUpperCase()} Top Hits`),
                    duration: 210,
                    artwork: String(item.artworkUrl100 || '').replace('100x100bb', '500x500bb'),
                    streamUrl: '',
                    language: lang,
                    quality: '320 kbps AAC (Resolved on Play)',
                    bitrate: '320 kbps AAC',
                    source: `Apple Music ${tf === 'monthly' ? 'Monthly' : 'Weekly'} Charts`
                })).filter(t => t.title && t.title !== 'Unknown Title');
            } catch (err) {
                console.warn(`[sync-charts] Apple RSS warning for ${lang}:`, err.message);
                return [];
            }
        };

        const syncSingleLang = async (lang, tf = 'daily') => {
            const BAD_ART = ['ab67706f00000002', 'charts-images.scdn.co'];
            const isBadArt = (url) => !url || BAD_ART.some(p => url.includes(p));
            const existingList = (chartsData.charts && chartsData.charts[lang] && (chartsData.charts[lang][tf] || chartsData.charts[lang]['daily'])) || [];
            const existingMap = new Map();
            existingList.forEach(e => {
                const key = (e.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                if (key && !existingMap.has(key)) existingMap.set(key, e);
            });

            // Enrich lookup from JioSaavn regional top 50 so tracks get crisp individual artwork & real IDs
            const saavnTracks = SAAVN_WEEKLY_PLAYLIST_MAP[lang] ? await fetchSaavnChartPlaylist(lang) : [];
            const saavnMap = new Map();
            saavnTracks.forEach(s => {
                const key = (s.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                if (key && !saavnMap.has(key)) saavnMap.set(key, s);
            });

            // For Weekly charts: prioritize dedicated weekly sources (JioSaavn Regional Top 50 / Apple Music RSS / distinct Spotify weekly feed)
            // so Weekly Hits never collapses into an identical copy of Daily Hits.
            const dailyTitles = new Set(
                ((chartsData.charts && chartsData.charts[lang] && chartsData.charts[lang]['daily']) || [])
                    .slice(0, 12)
                    .map(t => (t.title || '').toLowerCase().replace(/[^a-z0-9]/g, ''))
                    .filter(Boolean)
            );
            const sliceLimit = tf === 'monthly' ? 50 : 35;

            if (tf === 'weekly') {
                let weeklyCandidates = [];
                if (APPLE_RSS_COUNTRY_MAP[lang]) {
                    weeklyCandidates = await fetchAppleRssChart(lang, 'weekly');
                }
                if (weeklyCandidates.length < 10 && saavnTracks.length > 0) {
                    weeklyCandidates = [...saavnTracks];
                }
                // Also blend distinct Spotify weekly tracks when Spotify provides a distinct weekly feed
                const pid = SPOTIFY_TIMEFRAME_PLAYLIST_MAP[lang]?.weekly;
                const dailyPid = SPOTIFY_TIMEFRAME_PLAYLIST_MAP[lang]?.daily;
                if (pid && pid !== dailyPid) {
                    try {
                        const embedRes = await fetchHttps(`https://open.spotify.com/embed/playlist/${pid}`);
                        const match = embedRes.body.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
                        if (match) {
                            const entity = JSON.parse(match[1])?.props?.pageProps?.state?.data?.entity;
                            const list = entity?.trackList || [];
                            if (list.length > 0) {
                                const spWeekly = list.map((t, idx) => {
                                    const rawTitle = decodeHtmlEntities(t.title || 'Unknown Title').trim();
                                    const norm = rawTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
                                    const matched = saavnMap.get(norm) || existingMap.get(norm);
                                    return {
                                        id: matched?.id || `sp_${lang}_weekly_${idx + 1}`,
                                        spotifyId: t.uri?.replace('spotify:track:', '') || '',
                                        rank: idx + 1,
                                        title: rawTitle,
                                        artist: decodeHtmlEntities((t.subtitle || matched?.artist || 'Unknown Artist').replace(/\u00a0/g, ' ')),
                                        album: matched?.album || decodeHtmlEntities(entity?.title || 'Weekly Top Hits'),
                                        duration: Math.round((t.duration || 0) / 1000) || matched?.duration || 210,
                                        artwork: (matched && !isBadArt(matched.artwork)) ? matched.artwork : (entity?.coverArt?.sources?.[0]?.url || 'assets/foryou_radar.jpg'),
                                        streamUrl: matched?.streamUrl || '',
                                        language: lang,
                                        quality: chartStorage.inferTruthfulQualityFromUrl(matched?.streamUrl, matched?.quality || '320 kbps AAC (Resolved on Play)'),
                                        bitrate: chartStorage.inferTruthfulBitrateFromUrl(matched?.streamUrl, matched?.bitrate || '320 kbps AAC'),
                                        source: 'Spotify Weekly Charts',
                                        syncedAt: new Date().toISOString()
                                    };
                                });
                                if (weeklyCandidates.length === 0) weeklyCandidates = spWeekly;
                            }
                        }
                    } catch (e) {}
                }
                if (weeklyCandidates.length > 0) {
                    const dailyTopKey = (chartsData.charts?.[lang]?.daily?.[0]?.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                    const weeklyTopKey = (weeklyCandidates[0]?.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                    const uniqueWeeklyCount = weeklyCandidates.filter(t => {
                        const key = (t?.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                        return key && !dailyTitles.has(key);
                    }).length;
                    const cachedWeekly = chartsData.charts?.[lang]?.weekly || [];
                    if (cachedWeekly.length > 0 && dailyTopKey && weeklyTopKey === dailyTopKey && uniqueWeeklyCount < 6) {
                        // Avoid replacing a distinct cached feed with an effectively duplicated daily source.
                        return false;
                    }

                    // Preserve existing verified artworks & prioritize distinct ordering vs daily
                    const seenW = new Set();
                    const enrichedW = [];
                    for (const t of weeklyCandidates) {
                        const norm = (t.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                        if (!norm || seenW.has(norm)) continue;
                        seenW.add(norm);
                        const prev = existingMap.get(norm) || saavnMap.get(norm);
                        enrichedW.push({
                            ...t,
                            id: prev?.id && !String(prev.id).startsWith('sp_') ? prev.id : t.id,
                            artwork: !isBadArt(t.artwork) ? t.artwork : (prev && !isBadArt(prev.artwork) ? prev.artwork : 'assets/foryou_radar.jpg'),
                            streamUrl: t.streamUrl || prev?.streamUrl || '',
                            syncedAt: new Date().toISOString()
                        });
                    }
                    // For languages whose weekly source shares many daily tracks, surface non-daily-top tracks first so Weekly feels genuinely curated
                    const uniqueToWeekly = enrichedW.filter(t => !dailyTitles.has((t.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')));
                    const sharedWithDaily = enrichedW.filter(t => dailyTitles.has((t.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')));
                    const orderedWeekly = (uniqueToWeekly.length >= 6 ? [...uniqueToWeekly, ...sharedWithDaily] : enrichedW)
                        .slice(0, sliceLimit)
                        .map((item, idx) => ({ ...item, rank: idx + 1 }));
                    if (!chartsData.charts[lang]) chartsData.charts[lang] = {};
                    chartsData.charts[lang].weekly = orderedWeekly;
                    LAST_CHART_SYNC_MAP.set(`${lang}:weekly`, Date.now());
                    return true;
                }
            }

            const pid = SPOTIFY_TIMEFRAME_PLAYLIST_MAP[lang]?.[tf] || CHART_PLAYLIST_MAP[lang];
            const dailyPid = SPOTIFY_TIMEFRAME_PLAYLIST_MAP[lang]?.daily;
            if (tf === 'weekly' && pid && pid === dailyPid && weeklyCandidates.length === 0) {
                // Keep the last distinct weekly snapshot when no independent weekly source is available.
                // Re-labeling the daily source as weekly would report a false refresh and erase useful data.
                return false;
            }
            if (!pid) return false;
            try {
                const embedRes = await fetchHttps(`https://open.spotify.com/embed/playlist/${pid}`);
                const match = embedRes.body.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
                let list = [];
                let entity = null;
                if (match) {
                    const nextData = JSON.parse(match[1]);
                    entity = nextData?.props?.pageProps?.state?.data?.entity;
                    list = entity?.trackList || [];
                }

                // Fallback to Apple RSS or JioSaavn if Spotify embed returned empty
                if (!Array.isArray(list) || list.length === 0) {
                    const fallbackTracks = APPLE_RSS_COUNTRY_MAP[lang]
                        ? await fetchAppleRssChart(lang, tf)
                        : saavnTracks;
                    if (fallbackTracks.length > 0) {
                        if (!chartsData.charts[lang]) chartsData.charts[lang] = {};
                        chartsData.charts[lang][tf] = fallbackTracks.slice(0, sliceLimit).map((t, idx) => ({ ...t, rank: idx + 1, syncedAt: new Date().toISOString() }));
                        LAST_CHART_SYNC_MAP.set(`${lang}:${tf}`, Date.now());
                        return true;
                    }
                    return false;
                }

                const playlistCover = entity?.coverArt?.sources?.[0]?.url || entity?.visualIdentity?.image?.[1]?.url || entity?.visualIdentity?.image?.[0]?.url || 'https://charts-images.scdn.co/assets/locale_en/regional/daily/region_in_default.jpg';

                const seenTracks = new Set();
                const fresh = [];

                for (let idx = 0; idx < list.length; idx++) {
                    const t = list[idx];
                    const rawTitle = decodeHtmlEntities(t.title || 'Unknown Title').trim() || 'Unknown Title';
                    const norm = rawTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
                    const spotifyTrackId = t.uri?.replace('spotify:track:', '') || '';
                    const dedupKey = spotifyTrackId || norm;
                    if (dedupKey && seenTracks.has(dedupKey)) continue;
                    if (dedupKey) seenTracks.add(dedupKey);

                    const saavnMatched = saavnMap.get(norm);
                    const matched = existingMap.get(norm) || saavnMatched || existingList.find(e => {
                        const eNorm = (e.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                        return eNorm && norm && (eNorm.includes(norm) || norm.includes(eNorm));
                    });

                    const individualArtwork = (saavnMatched && !isBadArt(saavnMatched.artwork))
                        ? saavnMatched.artwork
                        : ((matched && !isBadArt(matched.artwork)) ? matched.artwork : playlistCover);
                    const verifiedStream = (matched && matched.streamUrl) ? matched.streamUrl : '';
                    const albumName = (matched && matched.album && !matched.album.startsWith('Spotify Hot Hits') && !matched.album.startsWith('Hot Hits'))
                        ? decodeHtmlEntities(matched.album)
                        : decodeHtmlEntities(entity?.title || 'Daily Top Hits');

                    fresh.push({
                        id: (matched?.id && !String(matched.id).startsWith('sp_')) ? matched.id : `sp_${lang}_${tf}_${fresh.length + 1}`,
                        spotifyId: spotifyTrackId,
                        rank: fresh.length + 1,
                        title: rawTitle,
                        artist: decodeHtmlEntities((t.subtitle || matched?.artist || 'Unknown Artist').replace(/\u00a0/g, ' ')),
                        album: albumName,
                        duration: Math.round((t.duration || 0) / 1000) || (matched?.duration || 210),
                        artwork: individualArtwork,
                        streamUrl: verifiedStream,
                        language: lang,
                        quality: chartStorage.inferTruthfulQualityFromUrl(verifiedStream, matched?.quality || '320 kbps AAC (Resolved on Play)'),
                        bitrate: chartStorage.inferTruthfulBitrateFromUrl(verifiedStream, matched?.bitrate || '320 kbps AAC'),
                        source: tf === 'monthly' ? 'Spotify Monthly Charts' : 'Spotify Live Charts',
                        spotifyUri: t.uri || '',
                        previewUrl: t.audioPreview?.url || null,
                        syncedAt: new Date().toISOString()
                    });
                }

                // For monthly charts, blend any distinct Saavn/Apple tracks after Spotify editorial picks so monthly is richer than daily
                if (tf === 'monthly' && saavnTracks.length > 0) {
                    for (const st of saavnTracks) {
                        const sNorm = (st.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                        if (!sNorm || seenTracks.has(sNorm)) continue;
                        seenTracks.add(sNorm);
                        fresh.push({ ...st, rank: fresh.length + 1, syncedAt: new Date().toISOString() });
                        if (fresh.length >= sliceLimit) break;
                    }
                }

                if (fresh.length === 0) return false;
                if (!chartsData.charts[lang]) chartsData.charts[lang] = {};
                chartsData.charts[lang][tf] = fresh.slice(0, sliceLimit);
                LAST_CHART_SYNC_MAP.set(`${lang}:${tf}`, Date.now());
                return true;
            } catch (err) {
                console.warn('[sync-charts] Live fetch warning for ' + lang + ' (' + tf + '):', err.message);
                return false;
            }
        };

        const runChartSync = async (targetLangs, targetTimeframes, { force = false } = {}) => {
            const now = Date.now();
            const stalePairs = [];
            for (const lang of targetLangs) {
                for (const tf of targetTimeframes) {
                    const key = `${lang}:${tf}`;
                    const lastSync = LAST_CHART_SYNC_MAP.get(key) || 0;
                    const lastAttempt = LAST_CHART_ATTEMPT_MAP.get(key) || 0;
                    const ttlMs = tf === 'weekly' ? 7 * ONE_DAY_MS : ONE_DAY_MS;
                    if (force || !lastSync || (now - lastSync) >= ttlMs) {
                        if (force || !lastAttempt || (now - lastAttempt) >= SYNC_RETRY_COOLDOWN_MS) {
                            stalePairs.push({ lang, tf, key });
                        }
                    }
                }
            }

            if (stalePairs.length === 0) {
                return { skipped: true, reason: 'fresh_within_ttl', updatedCount: 0 };
            }

            const batchKey = `${targetLangs.join(',')}|${targetTimeframes.join(',')}`;
            if (activeChartSyncPromises.has(batchKey)) {
                return activeChartSyncPromises.get(batchKey);
            }

            stalePairs.forEach(p => LAST_CHART_ATTEMPT_MAP.set(p.key, now));
            const syncJob = (async () => {
                let updatedCount = 0;
                const BATCH_SIZE = 3;
                for (let i = 0; i < targetLangs.length; i += BATCH_SIZE) {
                    const batch = targetLangs.slice(i, i + BATCH_SIZE);
                    const results = await Promise.all(
                        batch.map(async (lang) => {
                            const tfsForLang = targetTimeframes.filter(tf => force || stalePairs.some(p => p.lang === lang && p.tf === tf));
                            if (tfsForLang.length === 0) return 0;
                            const tfResults = await Promise.all(tfsForLang.map(tf => syncSingleLang(lang, tf)));
                            return tfResults.filter(Boolean).length;
                        })
                    );
                    updatedCount += results.reduce((sum, n) => sum + n, 0);
                }
                if (updatedCount > 0) {
                    LAST_CHART_SYNC_AT = Date.now();
                    LAST_CHART_SYNC_ATTEMPT_AT = LAST_CHART_SYNC_AT;
                    await persistChartsSnapshot();
                }
                return { skipped: false, updatedCount, attemptedPairs: stalePairs.length };
            })();

            activeChartSyncPromises.set(batchKey, syncJob);
            try {
                return await syncJob;
            } finally {
                activeChartSyncPromises.delete(batchKey);
            }
        };

        if (pathname === '/api/sync-charts' || pathname === '/sync-charts' || pathname === '/api/sync-weekly' || pathname === '/sync-weekly') {
            const clientIp = security.getClientIp(req);
            const rawLang = u.searchParams.get('lang');
            const defaultTf = pathname.includes('sync-weekly') ? 'weekly' : 'all';
            const reqTimeframe = (u.searchParams.get('timeframe') || defaultTf).toLowerCase();
            const wantsForce = u.searchParams.get('force') === 'true';

            const syncAuth = security.isAuthorizedWithEnv(req, ['CRON_SECRET', 'OMONK_SYNC_TOKEN']);
            if (wantsForce && !syncAuth.authorized) {
                res.writeHead(401, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                    'Cache-Control': 'no-cache, no-store, must-revalidate'
                });
                res.end(JSON.stringify({
                    success: false,
                    error: 'Unauthorized: CRON_SECRET required for forced chart refresh'
                }));
                return;
            }

            const isAuthorizedCron = syncAuth.authorized;
            if (!isAuthorizedCron && !syncRateLimiter.allow(`sync:${clientIp}`)) {
                res.writeHead(429, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                    'Cache-Control': 'no-cache, no-store, must-revalidate'
                });
                res.end(JSON.stringify({
                    success: false,
                    error: 'Too many chart sync requests. Please wait a minute.'
                }));
                return;
            }

            const isForced = wantsForce && isAuthorizedCron;
            const targetLangs = (!rawLang || rawLang === 'all')
                ? ['tamil', 'english', 'telugu', 'hindi', 'global', 'malayalam', 'kannada', 'punjabi', 'spanish', 'kpop', 'japanese', 'french']
                : [rawLang.toLowerCase()];

            const primaryLang = targetLangs[0] || 'tamil';
            const targetTimeframes = reqTimeframe === 'all' ? ['daily', 'weekly', 'monthly'] : [reqTimeframe];

            try {
                const syncResult = await runChartSync(targetLangs, targetTimeframes, { force: isForced });
                const currentDaily = (chartsData.charts && chartsData.charts[primaryLang] && chartsData.charts[primaryLang]['daily']) || [];
                const currentWeekly = (chartsData.charts && chartsData.charts[primaryLang] && chartsData.charts[primaryLang]['weekly']) || [];
                const currentMonthly = (chartsData.charts && chartsData.charts[primaryLang] && chartsData.charts[primaryLang]['monthly']) || [];
                const fallbackUsed = !syncResult.skipped && syncResult.updatedCount === 0;
                const syncSucceeded = Boolean(syncResult.skipped || syncResult.updatedCount > 0);
                res.writeHead(syncSucceeded ? 200 : 502, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    'Pragma': 'no-cache',
                    'Expires': '0'
                });
                res.end(JSON.stringify({
                    success: syncSucceeded,
                    fallbackUsed,
                    message: syncResult.skipped
                        ? `Charts already fresh for ${primaryLang.toUpperCase()}`
                        : (fallbackUsed
                            ? `Live chart sources unavailable; preserved cached snapshot for ${targetLangs.length > 1 ? 'ALL LANGUAGES' : primaryLang.toUpperCase()}`
                            : `Charts synchronized for ${targetLangs.length > 1 ? 'ALL LANGUAGES' : primaryLang.toUpperCase()}`),
                    languages: targetLangs,
                    timeframe: reqTimeframe,
                    syncedTimeframes: targetTimeframes,
                    updatedFeeds: syncResult.updatedCount,
                    cached: Boolean(syncResult.skipped),
                    count: currentDaily.length,
                    dailyCount: currentDaily.length,
                    weeklyCount: currentWeekly.length,
                    monthlyCount: currentMonthly.length,
                    topTrack: currentDaily[0]?.title || '',
                    topWeeklyTrack: currentWeekly[0]?.title || '',
                    storage: chartStorage.getStorageBackendInfo().backend,
                    last_sync: LAST_CHART_SYNC_AT ? new Date(LAST_CHART_SYNC_AT).toISOString() : null
                }));
            } catch (syncErr) {
                res.writeHead(502, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                    'Cache-Control': 'no-cache, no-store, must-revalidate'
                });
                res.end(JSON.stringify({
                    success: false,
                    fallbackUsed: true,
                    error: security.safeErrorMessage(syncErr, 'Live chart sync failed; existing cached charts retained')
                }));
            }
            return;
        }
        if (pathname === '/api/charts' || pathname === '/charts') {
            const chartType = (u.searchParams.get('type') || 'daily').toLowerCase();
            const lang = (u.searchParams.get('lang') || 'all').toLowerCase();
            const syncLang = lang === 'all' ? 'tamil' : lang;
            const syncKey = `${syncLang}:${chartType}`;
            const lastTfSyncAt = LAST_CHART_SYNC_MAP.get(syncKey) || 0;
            const tfTtlMs = chartType === 'weekly' ? 7 * ONE_DAY_MS : ONE_DAY_MS;
            if ((SPOTIFY_TIMEFRAME_PLAYLIST_MAP[syncLang]?.[chartType] || SAAVN_WEEKLY_PLAYLIST_MAP[syncLang] || APPLE_RSS_COUNTRY_MAP[syncLang]) &&
                (!lastTfSyncAt || Date.now() - lastTfSyncAt >= tfTtlMs)) {
                try {
                    await runChartSync(lang === 'all' ? ['tamil', 'english', 'telugu', 'hindi', 'global', 'malayalam', 'punjabi'] : [lang], [chartType]);
                } catch (syncErr) {
                    console.warn(`[charts] On-demand ${lang}/${chartType} sync failed:`, syncErr.message);
                }
            }
            let hits = [];
            if (lang === 'all') {
                const buckets = [];
                const chartMap = chartsData.charts || {};
                for (const l of Object.keys(chartMap)) {
                    let list = chartMap[l]?.[chartType] || [];
                    if ((!list || list.length === 0) && weeklyCache?.[l]?.[chartType]) {
                        const wcEntry = weeklyCache[l][chartType];
                        list = wcEntry.tracks || (Array.isArray(wcEntry) ? wcEntry : []);
                    }
                    if ((!list || list.length === 0)) list = chartMap[l]?.daily || [];
                    if (Array.isArray(list) && list.length > 0) buckets.push(list);
                }
                const seen = new Set();
                const maxLen = Math.max(0, ...buckets.map(b => b.length));
                for (let i = 0; i < maxLen && hits.length < 60; i++) {
                    for (const bucket of buckets) {
                        const t = bucket[i];
                        if (!t || !t.title) continue;
                        const k = String(t.id || t.title).toLowerCase();
                        if (seen.has(k)) continue;
                        seen.add(k);
                        hits.push(t);
                        if (hits.length >= 60) break;
                    }
                }
            } else {
                const langCharts = (chartsData.charts && chartsData.charts[lang]) || (chartsData.charts && chartsData.charts['tamil']) || {};
                hits = langCharts[chartType] || [];

                // Graceful fallback to weekly_cache if available
                if ((!hits || hits.length === 0) && weeklyCache && weeklyCache[lang] && weeklyCache[lang][chartType]) {
                    const wcEntry = weeklyCache[lang][chartType];
                    hits = wcEntry.tracks || (Array.isArray(wcEntry) ? wcEntry : []);
                }
                if ((!hits || hits.length === 0) && lang === 'global') {
                    const globalFallbackPool = [
                        ...(chartsData.charts?.english?.[chartType] || chartsData.charts?.english?.daily || []),
                        ...(chartsData.charts?.spanish?.[chartType] || chartsData.charts?.spanish?.daily || []),
                        ...(chartsData.charts?.kpop?.[chartType] || chartsData.charts?.kpop?.daily || []),
                        ...(chartsData.charts?.hindi?.[chartType] || chartsData.charts?.hindi?.daily || []),
                        ...(chartsData.charts?.tamil?.[chartType] || chartsData.charts?.tamil?.daily || [])
                    ];
                    const seenG = new Set();
                    hits = globalFallbackPool.filter(t => {
                        const k = String(t?.id || t?.title || '').toLowerCase();
                        if (!k || seenG.has(k)) return false;
                        seenG.add(k);
                        return true;
                    }).slice(0, 40);
                }
                if (!hits || hits.length === 0) {
                    hits = langCharts['daily'] || [];
                }
            }

            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-cache, no-store, must-revalidate'
            });
            res.end(JSON.stringify({
                success: true,
                type: chartType,
                language: lang,
                count: hits.length,
                lastSyncAt: LAST_CHART_SYNC_AT ? new Date(LAST_CHART_SYNC_AT).toISOString() : null,
                tracks: hits
            }));
            return;
        }

        // 3. Artists
        if (pathname === '/api/artists' || pathname === '/artists') {
            const lang = (u.searchParams.get('lang') || 'all').toLowerCase();
            let artists = [];
            if (lang === 'all') {
                const map = new Map();
                for (const l in (chartsData.artists || {})) {
                    for (const art of chartsData.artists[l]) {
                        if (!map.has(art.id)) map.set(art.id, art);
                    }
                }
                artists = Array.from(map.values());
            } else {
                artists = (chartsData.artists && chartsData.artists[lang]) || [];
            }
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'public, max-age=3600'
            });
            res.end(JSON.stringify({
                success: true,
                count: artists.length,
                artists: artists
            }));
            return;
        }

        // 4. Single Artist Detail
        if (pathname === '/api/artist' || pathname === '/artist') {
            const origQuery = (u.searchParams.get('name') || u.searchParams.get('id') || '').trim();
            const rawId = (u.searchParams.get('id') || u.searchParams.get('name') || '').toLowerCase().trim();
            const normId = rawId.replace(/[^a-z0-9]/g, '');
            let found = null;
            for (const l in (chartsData.artists || {})) {
                for (const art of chartsData.artists[l]) {
                    const aId = (art.id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                    const aName = (art.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                    if (aId === normId || aName === normId || (normId.length > 2 && (aId.includes(normId) || normId.includes(aId) || aName.includes(normId)))) {
                        found = JSON.parse(JSON.stringify(art));
                        found.topTracks = found.tracks || [];
                        break;
                    }
                }
                if (found) break;
            }
            if (!found && origQuery) {
                try {
                    const fallbackRes = await searchEngine.searchAll(origQuery, 35);
                    const matchedArtists = fallbackRes.artists || [];
                    const fallbackSongs = (fallbackRes.songs || []).filter(s => s.streamUrl);
                    const bestArt = matchedArtists.find(a => (a.name || a.title || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normId) || matchedArtists[0];
                    if (bestArt || fallbackSongs.length > 0) {
                        const artistDisplay = bestArt?.name || bestArt?.title || origQuery;
                        const artistArt = bestArt?.artwork || fallbackSongs[0]?.artwork || '';
                        const artistNorm = artistDisplay.toLowerCase().replace(/[^a-z0-9]/g, '');
                        const prioritized = [
                            ...fallbackSongs.filter(s => ((s.artist || s.primaryArtist || '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(artistNorm || normId))),
                            ...fallbackSongs.filter(s => !((s.artist || s.primaryArtist || '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(artistNorm || normId)))
                        ];
                        const mappedTracks = prioritized.map(s => ({
                            id: s.id,
                            title: s.title,
                            artist: s.artist || s.primaryArtist || artistDisplay,
                            album: s.album || artistDisplay,
                            duration: s.duration || 210,
                            artwork: s.artwork || artistArt,
                            streamUrl: s.streamUrl,
                            quality: chartStorage.inferTruthfulQualityFromUrl(s.streamUrl, s.quality),
                            bitrate: chartStorage.inferTruthfulBitrateFromUrl(s.streamUrl, s.bitrate)
                        }));
                        found = {
                            id: bestArt?.id || origQuery,
                            name: artistDisplay,
                            title: artistDisplay,
                            avatar: artistArt,
                            artwork: artistArt,
                            role: bestArt?.role || 'Artist',
                            listeners: 'Studio Verified Artist',
                            tracks: mappedTracks,
                            topTracks: mappedTracks
                        };
                    }
                } catch (e) {}
            }
            if (found) {
                if (!found.tracks) found.tracks = [];
                if (found.tracks.length < 25) {
                    try {
                        const searchRes = await searchEngine.searchAll(found.name, 35);
                        const fetchedSongs = (searchRes.songs || []).filter(s => s.streamUrl);
                        const existingTitles = new Set(found.tracks.map(t => (t.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')));
                        for (const s of fetchedSongs) {
                            const cleanT = (s.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                            if (!existingTitles.has(cleanT)) {
                                existingTitles.add(cleanT);
                                found.tracks.push({
                                    id: s.id,
                                    title: s.title,
                                    artist: s.artist || s.primaryArtist || found.name,
                                    album: s.album || found.name,
                                    duration: s.duration || 210,
                                    artwork: s.artwork || found.avatar,
                                    streamUrl: s.streamUrl,
                                    quality: chartStorage.inferTruthfulQualityFromUrl(s.streamUrl, s.quality),
                                    bitrate: chartStorage.inferTruthfulBitrateFromUrl(s.streamUrl, s.bitrate)
                                });
                            }
                        }
                    } catch (e) {}
                }
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(JSON.stringify({ success: true, artist: found }));
            } else {
                res.writeHead(404, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(JSON.stringify({ success: false, error: 'Artist not found' }));
            }
            return;
        }

        // 5. Unified Search (/api/search & /api/search/all)
        if (pathname === '/api/search' || pathname === '/search' || pathname === '/api/search/all' || pathname === '/search/all') {
            const q = u.searchParams.get('q') || u.searchParams.get('query') || '';
            const limit = parseInt(u.searchParams.get('limit') || '30', 10);
            const lang = u.searchParams.get('lang') || u.searchParams.get('language') || '';
            searchEngine.searchAll(q, limit, lang).then(results => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                    'Cache-Control': 'public, max-age=300',
                    'X-Cache': results.cacheHit ? 'HIT' : 'MISS'
                });
                res.end(JSON.stringify(results));
            }).catch(err => {
                res.writeHead(500, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Search failed') }));
            });
            return;
        }

function normalizeCanonicalTitle(title) {
    if (!title) return '';
    return title
        .toLowerCase()
        .replace(/\(from\s+["']?.*?["']?\)/gi, '')
        .replace(/[\(\[].*?[\)\]]/g, '')
        .replace(/\b(remastered|re-mastered|original motion picture soundtrack|full video|lyrical|lyrics|audio|video song|version|reprise|male|female|duet)\b/gi, '')
        .replace(/[^a-z0-9஀-௿ऀ-ॿఀ-౿ഀ-ൿ]/g, '')
        .trim();
}

function isSameSongOrReprise(candTitle, seedTitle) {
    if (!candTitle || !seedTitle) return false;
    const sc = normalizeCanonicalTitle(candTitle);
    const ss = normalizeCanonicalTitle(seedTitle);
    if (!sc || !ss) return false;
    if (sc === ss) return true;
    if (sc.length >= 6 && ss.length >= 6 && (sc.includes(ss) || ss.includes(sc))) return true;
    return false;
}

        // 5B2. Vibe-Matched Track Radio & Upstream Suggestions (/api/radio & /api/songs/:id/suggestions)
        if (pathname === '/api/radio' || pathname === '/radio' || (pathname.startsWith('/api/songs/') && pathname.endsWith('/suggestions'))) {
            let songId = u.searchParams.get('id') || '';
            if (!songId && pathname.startsWith('/api/songs/')) {
                const parts = pathname.split('/');
                if (parts.length >= 4) songId = parts[3];
            }
            let bodyParams = {};
            if (req.method === 'POST') {
                try {
                    bodyParams = await security.readJsonBody(req, 64 * 1024);
                } catch (bodyErr) {
                    res.writeHead(bodyErr.statusCode || 400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: bodyErr.message }));
                    return;
                }
            }
            vibeEngineServer.curateRadioQueue({
                id: songId || bodyParams.id || '',
                title: u.searchParams.get('title') || bodyParams.title || '',
                artist: u.searchParams.get('artist') || bodyParams.artist || '',
                album: u.searchParams.get('album') || bodyParams.album || '',
                lang: u.searchParams.get('lang') || bodyParams.lang || '',
                year: u.searchParams.get('year') || bodyParams.year || '',
                genre: u.searchParams.get('genre') || bodyParams.genre || '',
                bpm: u.searchParams.get('bpm') || bodyParams.bpm || '',
                mood: u.searchParams.get('mood') || bodyParams.mood || '',
                excludeIds: u.searchParams.get('excludeIds') || bodyParams.excludeIds || '',
                skippedIds: u.searchParams.get('skippedIds') || bodyParams.skippedIds || '',
                excludeTitles: u.searchParams.get('excludeTitles') || bodyParams.excludeTitles || '',
                blockedIds: u.searchParams.get('blockedIds') || bodyParams.blockedIds || '',
                blockedArtists: u.searchParams.get('blockedArtists') || bodyParams.blockedArtists || '',
                blockedTracks: u.searchParams.get('blockedTracks') || bodyParams.blockedTracks || '',
                seedHistory: u.searchParams.get('seedHistory') || bodyParams.seedHistory || bodyParams.sessionTracks || ''
            }).then(payload => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*',
                    'Cache-Control': 'no-store'
                });
                res.end(JSON.stringify(payload));
            }).catch(err => {
                res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Radio curation failed') }));
            });
            return;
        }

        // 5B. Album Detail
        if (pathname === '/api/album' || pathname === '/album') {
            const albumId = u.searchParams.get('id') || '';
            const albumTitle = u.searchParams.get('title') || u.searchParams.get('name') || u.searchParams.get('q') || '';
            
            (async () => {
                let norm = null;
                if (albumId && /^\d+$/.test(albumId)) {
                    try {
                        const albData = await searchEngine.fetchHttps(`/api/albums?id=${encodeURIComponent(albumId)}`);
                        if (albData && albData.data) {
                            norm = searchEngine.normalizeAlbum(albData.data);
                        }
                    } catch (e) {}
                }

                // If not found or missing tracks, search by album title to fetch all album songs
                if ((!norm || !norm.tracks || norm.tracks.length === 0) && (albumTitle || albumId)) {
                    const query = albumTitle || albumId;
                    try {
                        const searchResult = await searchEngine.searchAll(`${query} album`, 25, '');
                        const matchingSongs = (searchResult.songs || []).filter(s => {
                            const albName = (s.album || '').toLowerCase().trim();
                            const qLower = query.toLowerCase().trim();
                            return albName && (albName === qLower || albName.includes(qLower) || qLower.includes(albName));
                        });
                        
                        const matchedAlbum = (searchResult.albums || []).find(a => {
                            const aTitle = (a.title || '').toLowerCase().trim();
                            const qLower = query.toLowerCase().trim();
                            return aTitle && (aTitle === qLower || aTitle.includes(qLower) || qLower.includes(aTitle));
                        });

                        if (matchedAlbum && matchedAlbum.id && (!matchedAlbum.tracks || matchedAlbum.tracks.length === 0)) {
                            try {
                                const directAlb = await searchEngine.fetchHttps(`/api/albums?id=${encodeURIComponent(matchedAlbum.id)}`);
                                if (directAlb?.data) {
                                    norm = searchEngine.normalizeAlbum(directAlb.data);
                                }
                            } catch (e) {}
                        }

                        if (!norm && matchingSongs.length > 0) {
                            norm = {
                                id: matchedAlbum?.id || `alb_${Date.now()}`,
                                type: 'album',
                                title: matchedAlbum?.title || matchingSongs[0].album || query,
                                artist: matchedAlbum?.artist || matchingSongs[0].artist || 'Movie Soundtrack',
                                year: matchingSongs[0].year || '',
                                language: matchingSongs[0].language || 'tamil',
                                songCount: matchingSongs.length,
                                trackCount: matchingSongs.length,
                                artwork: matchedAlbum?.artwork || matchingSongs[0].artwork || matchingSongs[0].image || '',
                                tracks: matchingSongs
                            };
                        }
                    } catch (e) {}
                }

                if (norm) {
                    res.writeHead(200, {
                        'Content-Type': 'application/json',
                        'Access-Control-Allow-Origin': '*',
                        'Cache-Control': 'public, max-age=600'
                    });
                    res.end(JSON.stringify({ success: true, album: norm }));
                } else {
                    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: 'Album not found' }));
                }
            })().catch(e => {
                res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(e, 'Album lookup failed') }));
            });
            return;
        }

        // 6. Dynamic Track Resolution (/api/resolve) with Shared Strict Scoring & Confidence Gate
        if (pathname === '/api/resolve' || pathname === '/resolve') {
            const rawTitle = u.searchParams.get('title') || '';
            const rawArtist = u.searchParams.get('artist') || '';
            const rawAlbum = u.searchParams.get('album') || '';
            const rawLang = u.searchParams.get('lang') || '';
            const rawEra = u.searchParams.get('era') || '';
            const rawDuration = u.searchParams.get('duration') || '0';
            const youtubeId = u.searchParams.get('youtubeId') || '';
            const spotifyId = u.searchParams.get('spotifyId') || '';

            resolveEngine.resolveTrackMatch({
                title: rawTitle,
                artist: rawArtist,
                album: rawAlbum,
                lang: rawLang,
                era: rawEra,
                youtubeId,
                spotifyId,
                duration: parseFloat(rawDuration) || 0
            }).then(resolved => {
                if (resolved && resolved.success && resolved.track && resolved.track.streamUrl) {
                    res.writeHead(200, {
                        'Content-Type': 'application/json',
                        'Access-Control-Allow-Origin': '*',
                        'Cache-Control': 'public, max-age=86400'
                    });
                    res.end(JSON.stringify({
                        success: true,
                        track: resolved.track
                    }));
                } else {
                    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({
                        success: false,
                        error: resolved?.error || 'Matching track stream not found'
                    }));
                }
            }).catch(err => {
                res.writeHead(500, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Track resolution failed') }));
            });
            return;
        }

        // 7. Podcasts
        if (pathname === '/api/podcasts' || pathname === '/podcasts') {
            const q = u.searchParams.get('q') || '';
            const pods = await podcastsEngine.searchPodcasts(q);
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'public, max-age=1800'
            });
            res.end(JSON.stringify({
                success: true,
                count: pods.length,
                podcasts: pods
            }));
            return;
        }

        // 7B. Podcast Episodes / Detail
        if (pathname === '/api/podcast/episodes' || pathname === '/api/podcast/detail' || pathname === '/podcast/episodes' || pathname === '/podcast/detail') {
            const podId = u.searchParams.get('id') || '';
            const feedUrl = u.searchParams.get('feed') || '';
            const detail = await podcastsEngine.getPodcastDetail(podId, feedUrl);
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'public, max-age=1800'
            });
            res.end(JSON.stringify({
                success: true,
                podcast: detail.podcast,
                count: (detail.episodes || []).length,
                episodes: detail.episodes || []
            }));
            return;
        }

        // 8. Stream Redirect / Proxy (strict allowlist + DNS pinning + MIME check)
        if (pathname.startsWith('/stream') || pathname.startsWith('/api/stream')) {
            const clientIp = security.getClientIp(req);
            if (!streamRateLimiter.allow(`stream:${clientIp}`)) {
                res.writeHead(429, { 'Access-Control-Allow-Origin': '*' });
                res.end('Stream rate limit exceeded');
                return;
            }
            const rawUrl = u.searchParams.get('url') || '';
            if (!rawUrl) {
                res.writeHead(400, { 'Access-Control-Allow-Origin': '*' });
                res.end('Missing url parameter');
                return;
            }

            const fetchAndPipe = async (targetUrl, redirectCount) => {
                if (redirectCount > 4) {
                    res.writeHead(502, { 'Access-Control-Allow-Origin': '*' });
                    res.end('Too many redirects');
                    return;
                }
                if (!security.isAllowedAudioStreamUrl(targetUrl, { allowHttp: true })) {
                    res.writeHead(403, { 'Access-Control-Allow-Origin': '*' });
                    res.end('Forbidden stream target');
                    return;
                }
                try {
                    const targetU = new URL(targetUrl);
                    const records = await security.resolveAndVerifyPublicIp(targetU.hostname);
                    const lookup = security.createPinnedLookup(records);
                    const client = targetU.protocol === 'http:' ? http : https;
                    const reqHeaders = {
                        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                        'Accept': 'audio/*, application/octet-stream, */*;q=0.5'
                    };
                    if (req.headers.range) {
                        reqHeaders['Range'] = String(req.headers.range).slice(0, 128);
                    }
                    const proxyReq = client.get(targetUrl, { headers: reqHeaders, lookup, timeout: 15000 }, (upstreamRes) => {
                        if (upstreamRes.statusCode >= 300 && upstreamRes.statusCode < 400 && upstreamRes.headers.location) {
                            upstreamRes.resume();
                            let red = upstreamRes.headers.location;
                            try { red = new URL(red, targetUrl).href; } catch (e) { red = ''; }
                            if (!red || !security.isAllowedAudioStreamUrl(red, { allowHttp: true })) {
                                res.writeHead(403, { 'Access-Control-Allow-Origin': '*' });
                                res.end('Forbidden redirect target');
                                return;
                            }
                            void fetchAndPipe(red, redirectCount + 1);
                            return;
                        }
                        if (upstreamRes.statusCode < 200 || upstreamRes.statusCode >= 300) {
                            upstreamRes.resume();
                            res.writeHead(502, { 'Access-Control-Allow-Origin': '*' });
                            res.end('Audio source returned an unsuccessful response');
                            return;
                        }
                        const upstreamCt = upstreamRes.headers['content-type'] || '';
                        if (!security.isAudioContentTypeAllowed(upstreamCt)) {
                            upstreamRes.resume();
                            res.writeHead(415, { 'Access-Control-Allow-Origin': '*' });
                            res.end('Unsupported upstream media type');
                            return;
                        }
                        const headers = {
                            'Access-Control-Allow-Origin': '*',
                            'Access-Control-Allow-Headers': '*',
                            'X-Content-Type-Options': 'nosniff',
                            'Content-Security-Policy': "default-src 'none'; sandbox",
                            'Content-Type': upstreamCt || 'audio/mpeg',
                            'Accept-Ranges': 'bytes'
                        };
                        if (upstreamRes.headers['content-length']) headers['Content-Length'] = upstreamRes.headers['content-length'];
                        if (upstreamRes.headers['content-range']) headers['Content-Range'] = upstreamRes.headers['content-range'];
                        res.writeHead(upstreamRes.statusCode || 200, headers);
                        upstreamRes.pipe(res);
                    });
                    proxyReq.on('timeout', () => {
                        proxyReq.destroy(new Error('Upstream stream timeout'));
                    });
                    proxyReq.on('error', (err) => {
                        if (!res.headersSent) {
                            const status = err && err.code === 'ERR_SSRF_BLOCKED' ? 403 : 502;
                            res.writeHead(status, { 'Access-Control-Allow-Origin': '*' });
                        }
                        if (!res.writableEnded) res.end('Stream upstream error');
                    });
                } catch (e) {
                    if (!res.headersSent) {
                        const status = (e && e.code === 'ERR_SSRF_BLOCKED') ? 403 : 400;
                        res.writeHead(status, { 'Access-Control-Allow-Origin': '*' });
                    }
                    if (!res.writableEnded) res.end(e && e.code === 'ERR_SSRF_BLOCKED' ? 'Forbidden stream target' : 'Invalid URL');
                }
            };

            void fetchAndPipe(rawUrl, 0);
            return;
        }

        // 9. Version
        if (pathname === '/api/version' || pathname === '/version') {
            res.writeHead(200, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
            });
            res.end(JSON.stringify({ success: true, version: '9.3.8', build: 1796800000009, timestamp: Date.now() }));
            return;
        }

        if (pathname === '/api/trending' || pathname === '/trending') {
            const chart = u.searchParams.get('chart') || 'top-in';
            handleSpotifyTrending(chart, res);
            return;
        }

        if (pathname === '/health' || pathname === '/api/health') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                status: 'healthy',
                version: '9.3.8',
                storage: 'device-local-only',
                chartStore: chartStorage.getStorageBackendInfo()
            }));
            return;
        }



        // -------------------------------------------------------------
        // LRCLIB Synced Lyrics & Search
        // -------------------------------------------------------------
        if (pathname === '/api/lyrics/search' || pathname === '/lyrics/search') {
            const q = u.searchParams.get('q') || u.searchParams.get('query') || '';
            const language = u.searchParams.get('language') || '';
            const duration = u.searchParams.get('duration') || 0;
            lyricsEngine.searchLrclib(q, language, duration).then(results => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(JSON.stringify({ success: true, count: results.length, results }));
            }).catch(err => {
                res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Lyrics search failed') }));
            });
            return;
        }

        if (pathname === '/api/lyrics' || pathname === '/lyrics') {
            const lyricsId = u.searchParams.get('id') || u.searchParams.get('lyrics_id');
            // If explicit JioSaavn lyrics ID, proxy safely to JioSaavn
            if (lyricsId) {
                const saavnPath = `/api.php?__call=lyrics.getLyrics&lyrics_id=${encodeURIComponent(lyricsId)}&ctx=web6dot0&api_version=4&_format=json`;
                security.safeRequestRaw(`https://www.jiosaavn.com${saavnPath}`, {
                    method: 'GET',
                    timeoutMs: 6000,
                    maxRedirects: 2,
                    maxBytes: 1024 * 1024,
                    allowHttp: false,
                    allowedHosts: ['www.jiosaavn.com'],
                    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Accept': 'application/json' }
                }).then((saavnRes) => {
                    res.writeHead(saavnRes.statusCode || 200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(saavnRes.body);
                }).catch(() => {
                    res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ status: 'failure' }));
                });
                return;
            }

            const title = u.searchParams.get('title') || '';
            const artist = u.searchParams.get('artist') || '';
            const duration = parseFloat(u.searchParams.get('duration') || '0');
            const language = u.searchParams.get('language') || '';

            lyricsEngine.fetchLyrics(title, artist, duration, language).then(data => {
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(JSON.stringify(data));
            }).catch(err => {
                res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Lyrics lookup failed') }));
            });
            return;
        }

        // -------------------------------------------------------------
        // Direct Audio File Downloader Proxy (Allowlisted + DNS-pinned)
        // -------------------------------------------------------------
        if (pathname === '/api/download' || pathname === '/download') {
            const clientIp = security.getClientIp(req);
            if (!streamRateLimiter.allow(`download:${clientIp}`)) {
                res.writeHead(429, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: 'Download rate limit exceeded' }));
                return;
            }
            let rawUrl = u.searchParams.get('url') || '';
            const title = (u.searchParams.get('title') || 'Track').slice(0, 120);
            const artist = (u.searchParams.get('artist') || 'Unknown').slice(0, 120);

            const buildSafeFilename = (targetUrl) => {
                const lower = String(targetUrl || '').toLowerCase();
                let tag = '320kbps AAC';
                let ext = 'm4a';
                if (lower.includes('.mp3')) {
                    tag = 'Audio';
                    ext = 'mp3';
                } else if (lower.includes('.flac')) {
                    tag = 'FLAC';
                    ext = 'flac';
                } else if (lower.includes('.m4a') || lower.includes('.mp4') || lower.includes('saavncdn.com')) {
                    tag = lower.includes('_320.') ? '320kbps AAC' : (lower.includes('_160.') ? '160kbps AAC' : '320kbps AAC');
                    ext = 'm4a';
                } else if (lower.includes('.ogg') || lower.includes('.opus')) {
                    tag = 'Audio';
                    ext = 'ogg';
                }
                return `${artist} - ${title} [${tag}].${ext}`.replace(/[/\\:*?"<>|\r\n]/g, '');
            };

            const pipeAudio = async (targetUrl, redirectCount = 0) => {
                if (redirectCount > 4) {
                    res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: 'Too many redirects' }));
                    return;
                }
                if (targetUrl && targetUrl.includes('.saavncdn.com')) {
                    targetUrl = targetUrl.replace(/_(12|48|96|160)\.mp4/i, '_320.mp4');
                }
                if (!security.isAllowedAudioStreamUrl(targetUrl, { allowHttp: true })) {
                    res.writeHead(403, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: 'Forbidden download target' }));
                    return;
                }
                try {
                    const parsedUrl = new URL(targetUrl);
                    const records = await security.resolveAndVerifyPublicIp(parsedUrl.hostname);
                    const lookup = security.createPinnedLookup(records);
                    const mod = parsedUrl.protocol === 'https:' ? https : http;
                    const dReq = mod.get(targetUrl, {
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
                            'Accept': 'audio/*, application/octet-stream, */*;q=0.5'
                        },
                        lookup,
                        timeout: 15000
                    }, (dRes) => {
                        if (dRes.statusCode >= 300 && dRes.statusCode < 400 && dRes.headers.location) {
                            dRes.resume();
                            let red = dRes.headers.location;
                            try { red = new URL(red, targetUrl).href; } catch (e) { red = ''; }
                            if (!red || !security.isAllowedAudioStreamUrl(red, { allowHttp: true })) {
                                res.writeHead(403, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                                res.end(JSON.stringify({ success: false, error: 'Forbidden redirect target' }));
                                return;
                            }
                            void pipeAudio(red, redirectCount + 1);
                            return;
                        }
                        if (dRes.statusCode < 200 || dRes.statusCode >= 300) {
                            dRes.resume();
                            res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                            res.end(JSON.stringify({ success: false, error: `Upstream returned HTTP ${dRes.statusCode}` }));
                            return;
                        }
                        const upstreamCt = dRes.headers['content-type'] || '';
                        if (!security.isAudioContentTypeAllowed(upstreamCt)) {
                            dRes.resume();
                            res.writeHead(415, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                            res.end(JSON.stringify({ success: false, error: 'Unsupported upstream media type' }));
                            return;
                        }
                        const safeName = buildSafeFilename(targetUrl);
                        const headers = {
                            'Content-Type': 'application/octet-stream',
                            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
                            'X-Content-Type-Options': 'nosniff',
                            'Content-Security-Policy': "default-src 'none'; sandbox",
                            'Access-Control-Allow-Origin': '*',
                            'Cache-Control': 'no-cache'
                        };
                        if (dRes.headers['content-length']) headers['Content-Length'] = dRes.headers['content-length'];
                        res.writeHead(200, headers);
                        dRes.pipe(res);
                    });
                    dReq.on('timeout', () => dReq.destroy(new Error('Download upstream timeout')));
                    dReq.on('error', (err) => {
                        if (!res.headersSent) {
                            const status = err && err.code === 'ERR_SSRF_BLOCKED' ? 403 : 502;
                            res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                            res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Download upstream error') }));
                        } else if (!res.writableEnded) {
                            res.end();
                        }
                    });
                } catch (e) {
                    if (!res.headersSent) {
                        const status = e && e.code === 'ERR_SSRF_BLOCKED' ? 403 : 400;
                        res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                        res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(e, 'Invalid download target') }));
                    }
                }
            };

            if (rawUrl) {
                void pipeAudio(rawUrl, 0);
            } else {
                searchEngine.searchAll(`${title} ${artist}`, 3).then(data => {
                    const matched = (data.songs || []).find(s => s.streamUrl);
                    if (matched && matched.streamUrl) {
                        void pipeAudio(matched.streamUrl, 0);
                    } else {
                        res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                        res.end(JSON.stringify({ success: false, error: 'Audio stream not found' }));
                    }
                }).catch(err => {
                    res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Download lookup failed') }));
                });
            }
            return;
        }

        // -------------------------------------------------------------
        // Playlist & Media Importers (/api/import/*)
        // -------------------------------------------------------------
        if (pathname === '/api/import/youtube' || pathname === '/import/youtube') {
            const handleYt = (url) => {
                importEngine.importYouTube(url).then(data => {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify(data));
                }).catch(err => {
                    res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'YouTube import failed') }));
                });
            };

            if (req.method === 'POST') {
                security.readJsonBody(req, 64 * 1024).then(json => {
                    handleYt((json && json.url) || u.searchParams.get('url') || '');
                }).catch(e => {
                    res.writeHead(e.statusCode || 400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: e.message }));
                });
            } else {
                handleYt(u.searchParams.get('url') || '');
            }
            return;
        }

        if (pathname === '/api/import/spotify' || pathname === '/import/spotify') {
            const handleSp = (url) => {
                importEngine.importSpotify(url).then(data => {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify(data));
                }).catch(err => {
                    res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Spotify import failed') }));
                });
            };

            if (req.method === 'POST') {
                security.readJsonBody(req, 64 * 1024).then(json => {
                    handleSp((json && json.url) || u.searchParams.get('url') || '');
                }).catch(e => {
                    res.writeHead(e.statusCode || 400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: e.message }));
                });
            } else {
                handleSp(u.searchParams.get('url') || '');
            }
            return;
        }

        if (pathname === '/api/import/repair-artwork' || pathname === '/import/repair-artwork') {
            if (req.method !== 'POST') {
                res.writeHead(405, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: 'POST required' }));
                return;
            }
            security.readJsonBody(req, 512 * 1024).then(async (json) => {
                const tracks = Array.isArray(json.tracks) ? json.tracks.slice(0, 100) : [];
                const playlistCover = typeof json.playlistCover === 'string' ? json.playlistCover : '';
                const force = Boolean(json.force);
                const repaired = await importEngine.repairTracksArtwork(tracks, playlistCover, { force });
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: true, tracks: repaired }));
            }).catch(e => {
                res.writeHead(e.statusCode || 400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(e, 'Artwork repair failed') }));
            });
            return;
        }

        if (pathname === '/api/import/retry-failed' || pathname === '/import/retry-failed') {
            if (req.method !== 'POST') {
                res.writeHead(405, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: 'POST required' }));
                return;
            }
            security.readJsonBody(req, 512 * 1024).then(async (json) => {
                const tracks = Array.isArray(json.tracks) ? json.tracks.slice(0, 100) : [];
                const playlistName = typeof json.playlistName === 'string' ? json.playlistName : '';
                const result = await importEngine.retryFailedTracks(tracks, { playlistName });
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify(result));
            }).catch(e => {
                res.writeHead(e.statusCode || 400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(e, 'Retry failed tracks error') }));
            });
            return;
        }

        if (pathname === '/api/import/text' || pathname === '/import/text') {
            const handleTxt = (text) => {
                const data = importEngine.importText(text);
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify(data));
            };

            if (req.method === 'POST') {
                security.readJsonBody(req, 512 * 1024).then(json => {
                    handleTxt((json && json.text) || u.searchParams.get('text') || '');
                }).catch(e => {
                    res.writeHead(e.statusCode || 400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: e.message }));
                });
            } else {
                handleTxt(u.searchParams.get('text') || '');
            }
            return;
        }

        // -------------------------------------------------------------
        // Spotify-grade Autosuggest / Suggestions API (JioSaavn Autocomplete + LRU Cache + Fallback)
        // -------------------------------------------------------------
        if (pathname.startsWith('/suggest') || pathname.startsWith('/api/suggest') || pathname.startsWith('/api/search/suggestions')) {
            const q = (u.searchParams.get('q') || u.searchParams.get('query') || '').trim().slice(0, 120);
            const reqLang = (u.searchParams.get('lang') || u.searchParams.get('language') || '').toLowerCase().trim();
            if (!q) {
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: true, suggestions: [], tracks: [], albums: [] }));
                return;
            }

            const cacheKey = `${q.toLowerCase()}|${reqLang}`;
            const cachedSug = suggestCache.get(cacheKey);
            if (cachedSug && (Date.now() - cachedSug.at < SUGGEST_CACHE_TTL_MS)) {
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'X-Cache': 'HIT' });
                res.end(JSON.stringify(cachedSug.payload));
                return;
            }

            const cleanHtml = (str) => decodeHtmlEntities(String(str || ''));

            const formatDuration = (sec) => {
                if (!sec) return '3:30';
                const s = parseInt(sec, 10);
                if (isNaN(s)) return '3:30';
                const m = Math.floor(s / 60);
                const rem = s % 60;
                return m + ':' + (rem < 10 ? '0' : '') + rem;
            };

            const getHighResArt = (img) => {
                if (!img) return 'icon-512.png';
                return img.replace('50x50', '500x500').replace('150x150', '500x500');
            };

            const sendSuggestPayload = (payload) => {
                if (suggestCache.size >= 300) {
                    const oldest = suggestCache.keys().next().value;
                    if (oldest !== undefined) suggestCache.delete(oldest);
                }
                suggestCache.set(cacheKey, { at: Date.now(), payload });
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'X-Cache': 'MISS' });
                res.end(JSON.stringify(payload));
            };

            const saavnUrl = `https://www.jiosaavn.com/api.php?__call=autocomplete.get&_format=json&_marker=0&cc=in&includeMetaTags=1&query=${encodeURIComponent(q)}`;
            try {
                const saavnRes = await security.safeRequestRaw(saavnUrl, {
                    method: 'GET',
                    timeoutMs: 2800,
                    maxRedirects: 2,
                    maxBytes: 1024 * 1024,
                    allowHttp: false,
                    allowedHosts: ['www.jiosaavn.com'],
                    headers: { 'User-Agent': 'Mozilla/5.0' }
                });
                const d = JSON.parse(saavnRes.body.toString('utf8'));
                const suggestions = [];
                const tracks = [];
                const albums = [];

                if (d.topquery && Array.isArray(d.topquery.data)) {
                    for (const item of d.topquery.data) {
                        const t = cleanHtml(item.title);
                        if (t && !suggestions.includes(t)) suggestions.push(t);
                    }
                }

                if (d.songs && Array.isArray(d.songs.data)) {
                    for (const item of d.songs.data) {
                        const isJunk = /karaoke|instrumental|minus\s*one|originally\s*perf(?:or)?med|sped\s*up|slowed|lofi\s*covers/i.test((item.title || '') + ' ' + (item.description || ''));
                        if (isJunk && !/karaoke|instrumental|cover|slowed|remix|lofi/i.test(q)) continue;
                        const t = cleanHtml(item.title);
                        if (t && !suggestions.includes(t)) suggestions.push(t);
                        tracks.push({
                            id: item.id,
                            title: t,
                            artist: cleanHtml(item.description || item.music || ''),
                            album: cleanHtml(item.album || ''),
                            artwork: getHighResArt(item.image),
                            duration: formatDuration(item.more_info && item.more_info.duration),
                            source: 'JioSaavn',
                            audioQuality: '320 kbps AAC'
                        });
                    }
                }

                if (d.albums && Array.isArray(d.albums.data)) {
                    for (const item of d.albums.data) {
                        const t = cleanHtml(item.title);
                        if (t && !suggestions.includes(t)) suggestions.push(t);
                        albums.push({
                            id: item.id,
                            title: t,
                            artist: cleanHtml(item.music || item.description || ''),
                            artwork: getHighResArt(item.image)
                        });
                    }
                }

                // Deduplicate autocomplete tracks by id and title+artist
                const seenSugKeys = new Set();
                const uniqueTracks = [];
                for (const tr of tracks) {
                    const idKey = tr.id ? `id:${String(tr.id).toLowerCase()}` : '';
                    const metaKey = `ta:${String(tr.title || '').toLowerCase().trim()}|${String(tr.artist || '').toLowerCase().trim()}`;
                    if ((idKey && seenSugKeys.has(idKey)) || (tr.title && seenSugKeys.has(metaKey))) continue;
                    if (idKey) seenSugKeys.add(idKey);
                    if (tr.title) seenSugKeys.add(metaKey);
                    uniqueTracks.push(tr);
                    if (uniqueTracks.length >= 8) break;
                }
                tracks.length = 0;
                tracks.push(...uniqueTracks);

                const isIntlQuery = /shawn\s*mendes|camila\s*cabello|taylor\s*swift|ed\s*sheeran|billie\s*eilish|coldplay|the\s*weeknd/i.test(q);
                if (tracks.length < 8 || isIntlQuery) {
                    try {
                        const sResults = await searchEngine.searchAll(q, 8, reqLang);
                        const sSongs = (sResults && sResults.songs) || [];
                        const sAlbums = (sResults && sResults.albums) || [];
                        const mergedTracks = [...tracks];
                        for (const s of sSongs) {
                            if (mergedTracks.length >= 8) break;
                            const idKey = s.id ? `id:${String(s.id).toLowerCase()}` : '';
                            const metaKey = `ta:${String(s.title || '').toLowerCase().trim()}|${String(s.artist || '').toLowerCase().trim()}`;
                            if ((idKey && seenSugKeys.has(idKey)) || (s.title && seenSugKeys.has(metaKey))) continue;
                            if (idKey) seenSugKeys.add(idKey);
                            if (s.title) seenSugKeys.add(metaKey);
                            mergedTracks.push({
                                id: s.id,
                                title: s.title,
                                artist: s.artist,
                                album: s.album,
                                artwork: s.artwork,
                                duration: formatDuration(s.duration),
                                source: 'Catalog Search',
                                audioQuality: chartStorage.inferTruthfulQualityFromUrl(s.streamUrl, s.quality || '320 kbps AAC')
                            });
                        }
                        const fallbackTracks = mergedTracks;
                        const fallbackSuggestions = [...suggestions];
                        sSongs.forEach(s => {
                            if (s.title && !fallbackSuggestions.includes(s.title)) fallbackSuggestions.push(s.title);
                        });
                        if (fallbackSuggestions.length === 0) {
                            const cleanQ = q.replace(/songs?|hits?|tamil/gi, '').trim() || q;
                            fallbackSuggestions.push(`${cleanQ} songs`, `${cleanQ} hits`, `${cleanQ} melody`);
                        }
                        sendSuggestPayload({
                            success: true,
                            query: q,
                            suggestions: fallbackSuggestions.slice(0, 8),
                            tracks: fallbackTracks.slice(0, 5),
                            albums: (albums.length > 0 ? albums : sAlbums).slice(0, 3)
                        });
                        return;
                    } catch (err2) {}
                }

                sendSuggestPayload({
                    success: true,
                    query: q,
                    suggestions: suggestions.slice(0, 8),
                    tracks: tracks.slice(0, 5),
                    albums: albums.slice(0, 3)
                });
            } catch (e) {
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: true, query: q, suggestions: [], tracks: [], albums: [] }));
            }
            return;
        }

        // -------------------------------------------------------------
        // Spotify & YouTube playlist resolver
        // -------------------------------------------------------------
        if (pathname.startsWith('/resolve-playlist') || pathname.startsWith('/api/resolve-playlist')) {
            const inputUrl = u.searchParams.get('url') || '';
            if (/(playlist|album|track)\/([a-zA-Z0-9]+)/.test(inputUrl) || /spotify\.link|spotify:/i.test(inputUrl)) {
                importEngine.importSpotify(inputUrl).then(data => {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ ...data, cover: data.artwork || '' }));
                }).catch(err => {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Spotify resolve failed') }));
                });
                return;
            }

            // YouTube video / jukebox / chapters resolver
            if (inputUrl.includes('youtube.com') || inputUrl.includes('youtu.be')) {
                resolveYouTubeTracks(inputUrl).then(data => {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify(data));
                }).catch(err => {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'YouTube resolve failed') }));
                });
                return;
            }

            // Fallback for other URLs via Spotify oembed (strictly allowlisted host)
            if (!security.isSafeExternalHttpUrl(inputUrl, { allowHttp: false })) {
                res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: 'Unsupported or unsafe URL' }));
                return;
            }
            const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(inputUrl)}`;
            security.safeRequestRaw(oembedUrl, {
                method: 'GET',
                timeoutMs: 5000,
                maxRedirects: 2,
                maxBytes: 512 * 1024,
                allowHttp: false,
                allowedHosts: ['open.spotify.com']
            }).then(oeRes => {
                try {
                    const data = JSON.parse(oeRes.body.toString('utf8'));
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: true, platform: 'External', title: data.title || '', author: data.author_name || '', cover: data.thumbnail_url || '' }));
                } catch (e) {
                    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                    res.end(JSON.stringify({ success: false, error: 'Could not resolve oEmbed' }));
                }
            }).catch(err => {
                res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Could not resolve URL') }));
            });
            return;
        }

        // Always ensure `query` param exists if `q` was supplied
        if (u.searchParams.has('q') && !u.searchParams.has('query')) {
            u.searchParams.set('query', u.searchParams.get('q'));
        }

        // Search and stream API proxy
        let targetPath;
        if (!pathname || pathname === '/' || pathname.startsWith('/search')) {
            const q = u.searchParams.get('query') || '';
            const limit = u.searchParams.get('limit') || '35';
            targetPath = `/api/search/songs?query=${encodeURIComponent(q)}&limit=${encodeURIComponent(limit)}`;
        } else if (!pathname.startsWith('/api/')) {
            targetPath = '/api/' + pathname.replace(/^\//, '') + (u.searchParams.toString() ? '?' + u.searchParams.toString() : '');
        } else {
            targetPath = pathname + (u.searchParams.toString() ? '?' + u.searchParams.toString() : '');
        }

        const options = {
            hostname: UPSTREAM_HOST,
            port: 443,
            path: targetPath,
            method: 'GET',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
                'Referer': 'https://listenfree.in/',
                'Origin': 'https://listenfree.in',
                'Accept': 'application/json'
            }
        };

        const upstreamReq = https.request(options, (upstreamRes) => {
            res.writeHead(upstreamRes.statusCode || 200, {
                'Content-Type': upstreamRes.headers['content-type'] || 'application/json',
                'Access-Control-Allow-Origin': '*'
            });
            upstreamRes.pipe(res);
        });

        upstreamReq.on('error', (err) => {
            console.error('Upstream proxy error:', err);
            if (!res.headersSent) {
                res.writeHead(502, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(err, 'Upstream service unavailable') }));
            }
        });

        upstreamReq.setTimeout(9000, () => {
            upstreamReq.destroy(new Error('Upstream timeout'));
        });

        upstreamReq.end();
    } catch (e) {
        console.error('Request processing error:', e);
        if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: security.safeErrorMessage(e, 'Internal server error') }));
        }
    }
};
