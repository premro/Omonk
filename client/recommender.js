/**
 * Omonk TF-IDF + Cosine Similarity Song Recommender, Vibe Matcher & Anti-Repeat Engine
 * ----------------------------------------------------------------------------------
 * Translates the weighted feature-vector + TF-IDF tag + cosine similarity methodology
 * into a pure client-side JS module (zero Python, Streamlit, or deprecated Spotify API calls).
 *
 * Adapted Feature & Scoring Architecture:
 *  1. Weighted Feature Vectors per track:
 *     - Higher weights on vibe/taste attributes: mood, genre, language, learned user tag affinity
 *     - Lower weights on single-value identity/numerical metadata: year/era buckets, duration, plays/popularity
 *     - Continuous acoustic coordinates: MinMax-normalized BPM/tempo, energy, valence, danceability, acousticness
 *  2. Corpus-aware TF-IDF weighting + L2-normalized sparse vectors + exact Cosine Similarity:
 *     - IDF = log((1 + N) / (1 + df)) + 1 across active candidates & catalog pool
 *  3. Composite Session Seed Vector:
 *     - Blends active playing track with recent positive session tracks (completed >70% or liked)
 *     - Mixes high-vibe similarity with controlled discovery for fresh unplayed tracks
 *  4. Strict Anti-Repeat & Local Feedback Controls:
 *     - Persistent recentlyPlayedIds ring buffer (default size 20) in localStorage (+ IndexedDB mirror)
 *     - Catalog-exhaustion fallback: evicts ONLY the oldest 50% of history instead of repeating immediately
 *     - Artist cooldown penalty across the last 2-3 played songs
 *     - Local feedback tracking: boost on >70% completion or like; decayable penalty on early skips (<20s)
 *     - Score-weighted probabilistic sampling from the top 6-8 ranked candidates (never blind index 0)
 */

(function (global) {
  'use strict';

  const DEFAULT_CONFIG = {
    historySize: 20,              // Max track IDs kept in persistent anti-repeat buffer
    evictFraction: 0.5,           // Evict oldest 50% when entire candidate pool was played
    artistCooldownWindow: 3,      // Penalize tracks sharing primary artist with last 2-3 songs
    artistCooldownPenalties: [0.55, 0.36, 0.22], // Recency penalties for lag 1, 2, 3
    topKMin: 6,                   // Top candidate sampling window lower bound
    topKMax: 8,                   // Top candidate sampling window upper bound
    samplingTemperature: 0.16,    // Softmax temperature for top-K weighted selection
    completionThresholdRatio: 0.70, // >=70% played counts as positive completion
    earlySkipMaxSeconds: 20,      // <20s skip triggers negative feedback penalty
    skipMinDurationSeconds: 25,   // Ignore early-skip detection for ultra-short clips
    positiveSeedDecay: 0.65,      // Recency decay across recent liked/completed seed tracks
    activeSeedRatio: 0.68,        // Weight of current track vs composite positive session seeds
    // Vibe/taste attributes weighted significantly higher than single-value attributes
    fieldWeights: {
      mood: 2.5,
      genre: 2.25,
      language: 2.1,
      tempoTag: 1.25,
      artist: 0.85,
      album: 0.55,
      eraDecade: 0.65,
      eraBucket50: 0.35,
      playsBucket: 0.35,
      durationBucket: 0.30
    },
    // Blend weights between similarity subspaces, feedback, and discovery
    blendWeights: {
      vibeTfIdfCosine: 0.48,
      acousticCosine: 0.22,
      metadataCosine: 0.10,
      userFeedback: 0.12,
      discovery: 0.08
    }
  };

  let CONFIG = deepMergeConfig(DEFAULT_CONFIG, {});

  function deepMergeConfig(base, patch) {
    const out = { ...base };
    if (!patch || typeof patch !== 'object') return out;
    for (const key of Object.keys(patch)) {
      if (
        patch[key] &&
        typeof patch[key] === 'object' &&
        !Array.isArray(patch[key]) &&
        base[key] &&
        typeof base[key] === 'object' &&
        !Array.isArray(base[key])
      ) {
        out[key] = { ...base[key], ...patch[key] };
      } else {
        out[key] = patch[key];
      }
    }
    return out;
  }

  function configure(overrides = {}) {
    CONFIG = deepMergeConfig(CONFIG, overrides);
    return getConfig();
  }

  function getConfig() {
    return {
      ...CONFIG,
      artistCooldownPenalties: [...CONFIG.artistCooldownPenalties],
      fieldWeights: { ...CONFIG.fieldWeights },
      blendWeights: { ...CONFIG.blendWeights }
    };
  }

  // -------------------- Storage & Persistence --------------------

  const IDB_NAME = 'OmonkRecommenderDB';
  const IDB_STORE = 'state';
  let idbWriteTimer = null;
  let lastCatalogSize = 0;

  function getStorageKey() {
    if (global.ProfileManager && typeof global.ProfileManager.getStorageKey === 'function') {
      return global.ProfileManager.getStorageKey('recommender_state_v1');
    }
    return 'lossless_recommender_state_v1';
  }

  function createEmptyState() {
    return {
      recentlyPlayedIds: [],
      recentArtists: [],          // Up to last 6 primary artist keys (newest first or last - stored newest first)
      recentMeta: [],             // [{ id, canonTitle, artistKey, playedAt }]
      trackFeedback: {},          // { [id]: { boost: number, skipPenalty: number, likes: number, completes: number, skips: number, updatedAt: number } }
      tagAffinity: {},            // { [tag]: number } positive or negative weight for mood/genre/lang/artist tags
      positiveSeeds: [],          // Recent positively-rated track snapshots for composite seed vector
      playCounts: {},             // { [id]: number }
      totalTransitions: 0,
      updatedAt: Date.now()
    };
  }

  function loadState() {
    const base = createEmptyState();
    try {
      if (typeof global.localStorage !== 'undefined') {
        const raw = global.localStorage.getItem(getStorageKey());
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            if (Array.isArray(parsed.recentlyPlayedIds)) base.recentlyPlayedIds = parsed.recentlyPlayedIds.map(String);
            if (Array.isArray(parsed.recentArtists)) base.recentArtists = parsed.recentArtists.map(String);
            if (Array.isArray(parsed.recentMeta)) base.recentMeta = parsed.recentMeta;
            if (parsed.trackFeedback && typeof parsed.trackFeedback === 'object') base.trackFeedback = parsed.trackFeedback;
            if (parsed.tagAffinity && typeof parsed.tagAffinity === 'object') base.tagAffinity = parsed.tagAffinity;
            if (Array.isArray(parsed.positiveSeeds)) base.positiveSeeds = parsed.positiveSeeds;
            if (parsed.playCounts && typeof parsed.playCounts === 'object') base.playCounts = parsed.playCounts;
            if (typeof parsed.totalTransitions === 'number') base.totalTransitions = parsed.totalTransitions;
            if (typeof parsed.updatedAt === 'number') base.updatedAt = parsed.updatedAt;
          }
        }
      }
    } catch (e) {}
    return base;
  }

  let state = loadState();

  function reloadForProfile() {
    state = loadState();
    return state;
  }

  function pruneOldTrackFeedback() {
    const entries = Object.entries(state.trackFeedback || {});
    if (entries.length <= 250) return;
    entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
    state.trackFeedback = Object.fromEntries(entries.slice(0, 200));
  }

  function scheduleIndexedDBMirror(snapshotKey, snapshotJson) {
    if (typeof indexedDB === 'undefined') return;
    if (idbWriteTimer) clearTimeout(idbWriteTimer);
    idbWriteTimer = setTimeout(() => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'key' });
          }
        };
        req.onsuccess = (e) => {
          try {
            const db = e.target.result;
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put({ key: snapshotKey, value: snapshotJson, updatedAt: Date.now() });
          } catch (err) {}
        };
      } catch (e) {}
    }, 250);
  }

  function saveState() {
    try {
      state.updatedAt = Date.now();
      pruneOldTrackFeedback();
      const key = getStorageKey();
      const serialized = JSON.stringify(state);
      if (typeof global.localStorage !== 'undefined') {
        global.localStorage.setItem(key, serialized);
      }
      scheduleIndexedDBMirror(key, serialized);
    } catch (e) {}
  }

  // Hydrate asynchronously from IndexedDB if localStorage was cleared/empty
  (function hydrateFromIndexedDB() {
    try {
      if (typeof indexedDB === 'undefined') return;
      if (state.recentlyPlayedIds.length > 0 || Object.keys(state.tagAffinity).length > 0) return;
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = (e) => {
        try {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) return;
          const tx = db.transaction(IDB_STORE, 'readonly');
          const key = getStorageKey();
          const getReq = tx.objectStore(IDB_STORE).get(key);
          getReq.onsuccess = () => {
            const row = getReq.result;
            if (row && row.value && state.recentlyPlayedIds.length === 0) {
              try {
                const parsed = JSON.parse(row.value);
                if (parsed && typeof parsed === 'object') {
                  state = { ...createEmptyState(), ...parsed };
                  if (typeof global.localStorage !== 'undefined') {
                    global.localStorage.setItem(key, row.value);
                  }
                }
              } catch (err) {}
            }
          };
        } catch (err) {}
      };
    } catch (e) {}
  })();

  // -------------------- Metadata & Normalization Helpers --------------------

  function normalizeTitleKey(title) {
    if (!title) return '';
    return String(title)
      .toLowerCase()
      .replace(/\(from\s+["']?.*?["']?\)/gi, '')
      .replace(/[\(\[].*?[\)\]]/g, '')
      .replace(/\b(remastered|re-mastered|original motion picture soundtrack|full video|lyrical|lyrics|audio|video song|version|reprise|male|female|duet|acoustic|slowed|reverb|lofi|lo-fi)\b/gi, '')
      .replace(/[^a-z0-9\u0B80-\u0BFF\u0900-\u097F\u0C00-\u0C7F\u0D00-\u0D7F]/g, '')
      .trim();
  }

  function isSameSongOrReprise(titleA, titleB) {
    if (!titleA || !titleB) return false;
    const ca = normalizeTitleKey(titleA);
    const cb = normalizeTitleKey(titleB);
    if (!ca || !cb) return false;
    if (ca === cb) return true;
    if (ca.length >= 6 && cb.length >= 6 && (ca.includes(cb) || cb.includes(ca))) return true;
    return false;
  }

  function isPodcastTrack(track) {
    if (!track) return false;
    return Boolean(
      track.isPodcast ||
      track.quality === 'Podcast Audio Stream' ||
      track.type === 'podcast' ||
      String(track.id || '').startsWith('pod_')
    );
  }

  function splitArtists(artistStr) {
    if (!artistStr) return [];
    const raw = typeof artistStr === 'string'
      ? artistStr
      : (Array.isArray(artistStr) ? artistStr.map(a => (typeof a === 'string' ? a : (a?.name || ''))).join(', ') : '');
    return raw
      .split(/[,&;/]|(?:\s+(?:feat\.?|ft\.?|x|with)\s+)/i)
      .map(s => s.replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase())
      .filter(s => s && !/^(unknown|unknown artist|various artists|various|va|soundtrack|ost)$/.test(s));
  }

  function getPrimaryArtistKey(track) {
    if (!track) return '';
    const ve = global.VibeEngine;
    if (ve && typeof ve.pickComposerOrPrimaryArtist === 'function') {
      const picked = String(ve.pickComposerOrPrimaryArtist(track.artist || '') || '').replace(/[.\-_]/g, ' ').trim().toLowerCase();
      if (picked && picked !== 'unknown' && picked !== 'unknown artist') return picked;
    }
    const list = splitArtists(track.artist || track.primaryArtist || '');
    return list[0] || '';
  }

  function parseYear(track) {
    if (!track) return 0;
    const raw = parseInt(track.year || track.releaseYear || 0, 10);
    if (raw >= 1940 && raw <= 2030) return raw;
    const match = String(track.album || track.title || '').match(/\b(19[4-9]\d|20[0-2]\d)\b/);
    return match ? parseInt(match[1], 10) : 0;
  }

  function parsePlaysOrPopularity(track) {
    if (!track) return 50;
    const plays = Number(track.plays ?? track.playCount ?? track.play_count ?? track.streams ?? 0);
    if (Number.isFinite(plays) && plays > 0) {
      // Log scale [1 .. 10^8] -> [10 .. 100]
      return Math.min(100, Math.max(5, Math.round((Math.log10(plays + 1) / 8) * 100)));
    }
    const pop = Number(track.popularity);
    if (Number.isFinite(pop) && pop >= 0 && pop <= 100) return pop;
    const rank = Number(track.rank);
    if (Number.isFinite(rank) && rank > 0) {
      return Math.max(20, Math.min(100, 102 - Math.min(80, rank * 2)));
    }
    return 50;
  }

  function parseDuration(track) {
    if (!track) return 210;
    const d = Number(track.duration);
    return (Number.isFinite(d) && d > 0) ? d : 210;
  }

  function extractLanguage(track) {
    if (!track) return '';
    const ve = global.VibeEngine;
    if (ve && typeof ve.detectLanguage === 'function') {
      const dl = ve.detectLanguage(track);
      if (dl) return String(dl).toLowerCase().trim();
    }
    const raw = String(track.language || '').toLowerCase().trim();
    return (raw && raw !== 'unknown' && raw !== 'all' && raw !== 'mixed') ? raw : '';
  }

  function extractAcousticsAndMood(track) {
    const ve = global.VibeEngine;
    const sp = global.SpotifyEngine;
    let bpm = Number(track?.bpm || track?.audioFeatures?.tempo || 0);
    let energy = track?.energy !== undefined ? Number(track.energy) : Number(track?.audioFeatures?.energy);
    let mood = String(track?.mood || track?.vibe || '').toLowerCase().trim();
    let genre = String(track?.genre || track?.category || '').toLowerCase().trim();
    let tempoTag = typeof track?.tempo === 'string' ? track.tempo.toLowerCase().trim() : '';

    if (ve && typeof ve.inferAcoustics === 'function') {
      const ac = ve.inferAcoustics(track);
      if (!Number.isFinite(bpm) || bpm <= 0) bpm = ac.bpm;
      if (!Number.isFinite(energy) || energy < 0 || energy > 1) energy = ac.energy;
      if (!mood) mood = ac.mood;
      if (!genre) genre = ac.genre;
      if (!tempoTag) tempoTag = ac.tempo;
    }

    const spFeat = (sp && typeof sp.deriveAcousticFeatures === 'function' && track)
      ? sp.deriveAcousticFeatures(track)
      : null;

    const vibeCategory = (ve && typeof ve.detectVibeCategory === 'function')
      ? ve.detectVibeCategory(track)
      : (mood || 'melodic');

    const finalBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : (spFeat?.tempoBpm || 105);
    const finalEnergy = (Number.isFinite(energy) && energy >= 0 && energy <= 1) ? energy : (spFeat?.energy ?? 0.6);
    const finalValence = Number.isFinite(Number(track?.valence)) ? Number(track.valence) : (spFeat?.valence ?? 0.55);
    const finalDance = Number.isFinite(Number(track?.danceability)) ? Number(track.danceability) : (spFeat?.danceability ?? 0.65);
    const finalAcoustic = Number.isFinite(Number(track?.acousticness)) ? Number(track.acousticness) : (spFeat?.acousticness ?? 0.35);

    if (!tempoTag) {
      tempoTag = finalBpm > 116 ? 'fast' : (finalBpm < 88 ? 'slow' : 'medium');
    }

    return {
      bpm: finalBpm,
      energy: finalEnergy,
      valence: finalValence,
      danceability: finalDance,
      acousticness: finalAcoustic,
      mood: mood || vibeCategory || 'melodic',
      vibeCategory: vibeCategory || mood || 'melodic',
      genre: genre || vibeCategory || 'pop',
      tempoTag,
      language: extractLanguage(track)
    };
  }

  // -------------------- Feature Extraction (TF-IDF + Metadata Buckets + Continuous) --------------------

  /**
   * Builds discrete weighted tokens inspired by Spotify-Recommendation-System's TfidfVectorizer on genres +
   * discretized OHE buckets. Returns separate tag map (vibe/taste tokens) and metadata bucket map.
   */
  function extractTrackTokens(track) {
    if (!track) return { vibeTokens: new Map(), metaTokens: new Map(), rawTags: [] };

    const ac = extractAcousticsAndMood(track);
    const fw = CONFIG.fieldWeights;
    const vibeTokens = new Map();
    const metaTokens = new Map();
    const rawTags = [];

    const addToken = (map, token, weight) => {
      if (!token || !weight) return;
      map.set(token, (map.get(token) || 0) + weight);
      rawTags.push(token);
    };

    // High-weight vibe & taste tokens (explicit + inferred)
    const moodParts = String(ac.mood || '').split(/[,/|]+/).map(s => s.trim()).filter(s => s && s !== 'unknown');
    moodParts.forEach(m => addToken(vibeTokens, `mood:${m}`, fw.mood));
    if (ac.vibeCategory && !moodParts.includes(ac.vibeCategory)) {
      addToken(vibeTokens, `mood:${ac.vibeCategory}`, fw.mood * 0.9);
    }

    const genreParts = String(ac.genre || '').split(/[,/|]+/).map(s => s.trim()).filter(s => s && s !== 'unknown' && s !== 'pop');
    if (genreParts.length > 0) {
      genreParts.forEach(g => addToken(vibeTokens, `genre:${g}`, fw.genre));
    } else if (ac.genre === 'pop') {
      addToken(vibeTokens, 'genre:pop', fw.genre * 0.55);
    }
    // Include title/album tag tokens if provided as explicit tags/keywords array
    if (Array.isArray(track.tags)) {
      track.tags.forEach(t => {
        const clean = String(t || '').toLowerCase().trim();
        if (clean && clean !== 'unknown') addToken(vibeTokens, `tag:${clean}`, fw.genre * 0.85);
      });
    }

    if (ac.language) {
      addToken(vibeTokens, `lang:${ac.language}`, fw.language);
    }
    if (ac.tempoTag) {
      addToken(vibeTokens, `tempo:${ac.tempoTag}`, fw.tempoTag);
    }

    // Artist & Album tokens (moderate/lower weight than vibe tags so vibe wins over blind artist clustering)
    const artists = splitArtists(track.artist || track.primaryArtist || '');
    artists.slice(0, 3).forEach((art, idx) => {
      addToken(vibeTokens, `artist:${art}`, idx === 0 ? fw.artist : fw.artist * 0.6);
    });

    const albumClean = String(track.album || '').toLowerCase().replace(/\(.*?\)/g, '').trim();
    if (albumClean && albumClean.length >= 3 && !/^(single|studio single|unknown|best of|hits)$/.test(albumClean)) {
      addToken(vibeTokens, `album:${albumClean}`, fw.album);
    }

    // Single-value metadata attributes discretized into buckets (adapted from Spotify-Recommendation-System OHE buckets)
    const year = parseYear(track);
    if (year > 0) {
      const eraBucket50 = Math.floor(year / 50) * 50;
      const decadeBucket = Math.floor(year / 10) * 10;
      addToken(metaTokens, `era50:${eraBucket50}`, fw.eraBucket50);
      addToken(metaTokens, `era10:${decadeBucket}`, fw.eraDecade);
    }

    const popularity = parsePlaysOrPopularity(track);
    const popBucket5 = Math.floor(popularity / 5) * 5;
    addToken(metaTokens, `pop5:${popBucket5}`, fw.playsBucket);

    const duration = parseDuration(track);
    const durBucket30 = Math.floor(duration / 30) * 30;
    addToken(metaTokens, `dur30:${durBucket30}`, fw.durationBucket);

    return { vibeTokens, metaTokens, rawTags, ac, popularity, year, duration };
  }

  /**
   * Computes corpus Document Frequency & smooth IDF across a list of tracks.
   * Formula: idf(t) = log((1 + N) / (1 + df(t))) + 1  (matches scikit-learn TfidfVectorizer smooth_idf=True)
   */
  function buildTfIdfIndex(tracks = []) {
    const valid = (Array.isArray(tracks) ? tracks : []).filter(Boolean);
    if (valid.length > 0) {
      lastCatalogSize = Math.max(lastCatalogSize, valid.length);
    }
    const N = Math.max(1, valid.length);
    const dfVibe = new Map();
    const dfMeta = new Map();

    // Also compute dynamic MinMax bounds for numeric features
    const bounds = {
      bpm: { min: 60, max: 180 },
      energy: { min: 0, max: 1 },
      valence: { min: 0, max: 1 },
      danceability: { min: 0, max: 1 },
      acousticness: { min: 0, max: 1 },
      duration: { min: 90, max: 360 },
      popularity: { min: 0, max: 100 }
    };

    const parsedCache = new Map();
    for (const t of valid) {
      const tokens = extractTrackTokens(t);
      const tid = trackCacheKey(t);
      if (tid) parsedCache.set(tid, tokens);

      for (const term of tokens.vibeTokens.keys()) {
        dfVibe.set(term, (dfVibe.get(term) || 0) + 1);
      }
      for (const term of tokens.metaTokens.keys()) {
        dfMeta.set(term, (dfMeta.get(term) || 0) + 1);
      }
      if (tokens.ac.bpm > 0) {
        bounds.bpm.min = Math.min(bounds.bpm.min, tokens.ac.bpm);
        bounds.bpm.max = Math.max(bounds.bpm.max, tokens.ac.bpm);
      }
      if (tokens.duration > 0) {
        bounds.duration.min = Math.min(bounds.duration.min, tokens.duration);
        bounds.duration.max = Math.max(bounds.duration.max, tokens.duration);
      }
      if (tokens.popularity >= 0) {
        bounds.popularity.min = Math.min(bounds.popularity.min, tokens.popularity);
        bounds.popularity.max = Math.max(bounds.popularity.max, tokens.popularity);
      }
    }

    const idfVibe = (term) => Math.log((1 + N) / (1 + (dfVibe.get(term) || 0))) + 1;
    const idfMeta = (term) => Math.log((1 + N) / (1 + (dfMeta.get(term) || 0))) + 1;

    function minMax(val, b) {
      const span = b.max - b.min;
      if (span <= 1e-6) return 0.5;
      return Math.min(1, Math.max(0, (val - b.min) / span));
    }

    function vectorize(track) {
      const tid = trackCacheKey(track);
      const tokens = (tid && parsedCache.get(tid)) || extractTrackTokens(track);

      const vibeVec = normalizeSparseVector(applyIdfMap(tokens.vibeTokens, idfVibe));
      const metaVec = normalizeSparseVector(applyIdfMap(tokens.metaTokens, idfMeta));

      // MinMax-scaled continuous subspace vector (weighted toward acoustic vibe over raw duration/plays)
      const ac = tokens.ac;
      const numRaw = [
        minMax(ac.bpm, bounds.bpm) * 1.1,
        minMax(ac.energy, bounds.energy) * 1.25,
        minMax(ac.valence, bounds.valence) * 0.9,
        minMax(ac.danceability, bounds.danceability) * 0.9,
        minMax(ac.acousticness, bounds.acousticness) * 1.0,
        minMax(tokens.duration, bounds.duration) * 0.35,
        minMax(tokens.popularity, bounds.popularity) * 0.35
      ];
      const audioVec = normalizeDenseVector(numRaw);

      return { vibeVec, metaVec, audioVec, tokens };
    }

    return {
      N,
      vectorize,
      idfVibe,
      idfMeta,
      bounds
    };
  }

  function trackCacheKey(track) {
    if (!track) return '';
    return String(track.id || `${track.title || ''}::${track.artist || ''}`);
  }

  function applyIdfMap(tfMap, idfFn) {
    const out = new Map();
    for (const [term, tf] of tfMap.entries()) {
      out.set(term, tf * idfFn(term));
    }
    return out;
  }

  function normalizeSparseVector(map) {
    let normSq = 0;
    for (const v of map.values()) normSq += v * v;
    const norm = Math.sqrt(normSq);
    if (norm <= 1e-9) return new Map();
    const out = new Map();
    for (const [k, v] of map.entries()) out.set(k, v / norm);
    return out;
  }

  function normalizeDenseVector(arr) {
    let normSq = 0;
    for (const v of arr) normSq += v * v;
    const norm = Math.sqrt(normSq);
    if (norm <= 1e-9) return arr.map(() => 0);
    return arr.map(v => v / norm);
  }

  function cosineSimilaritySparse(vecA, vecB) {
    if (!vecA || !vecB || vecA.size === 0 || vecB.size === 0) return 0;
    const [smaller, larger] = vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];
    let dot = 0;
    for (const [k, v] of smaller.entries()) {
      const other = larger.get(k);
      if (other !== undefined) dot += v * other;
    }
    return Math.min(1, Math.max(-1, dot));
  }

  function cosineSimilarityDense(arrA, arrB) {
    if (!arrA || !arrB || arrA.length !== arrB.length) return 0;
    let dot = 0;
    for (let i = 0; i < arrA.length; i++) dot += arrA[i] * arrB[i];
    return Math.min(1, Math.max(-1, dot));
  }

  /**
   * Public feature vector builder for external inspection & testing.
   */
  function buildFeatureVector(track, corpus = null) {
    const index = corpus ? buildTfIdfIndex(corpus) : buildTfIdfIndex([track]);
    return index.vectorize(track);
  }

  function buildCompositeSeedVector(seedTrack, index, positiveSeeds = []) {
    const primaryVec = seedTrack ? index.vectorize(seedTrack) : null;
    const extras = (Array.isArray(positiveSeeds) ? positiveSeeds : [])
      .filter(s => s && (!seedTrack || String(s.id) !== String(seedTrack.id)))
      .slice(0, 5);

    if (!primaryVec && extras.length === 0) return null;
    if (extras.length === 0) return primaryVec;

    const vibeAcc = new Map();
    const metaAcc = new Map();
    const audioLen = primaryVec ? primaryVec.audioVec.length : 7;
    const audioAcc = new Array(audioLen).fill(0);

    const addWeighted = (vec, w) => {
      if (!vec || w <= 0) return;
      for (const [k, v] of vec.vibeVec.entries()) vibeAcc.set(k, (vibeAcc.get(k) || 0) + v * w);
      for (const [k, v] of vec.metaVec.entries()) metaAcc.set(k, (metaAcc.get(k) || 0) + v * w);
      for (let i = 0; i < audioLen; i++) audioAcc[i] += (vec.audioVec[i] || 0) * w;
    };

    const primaryWeight = primaryVec ? CONFIG.activeSeedRatio : 0;
    if (primaryVec) addWeighted(primaryVec, primaryWeight);

    const extraBudget = primaryVec ? (1 - primaryWeight) : 1;
    let totalExtraWeight = 0;
    const extraWeights = extras.map((_, idx) => {
      const w = Math.pow(CONFIG.positiveSeedDecay, idx);
      totalExtraWeight += w;
      return w;
    });
    extras.forEach((s, idx) => {
      const vec = index.vectorize(s);
      const w = extraBudget * (extraWeights[idx] / (totalExtraWeight || 1));
      addWeighted(vec, w);
    });

    return {
      vibeVec: normalizeSparseVector(vibeAcc),
      metaVec: normalizeSparseVector(metaAcc),
      audioVec: normalizeDenseVector(audioAcc),
      tokens: primaryVec ? primaryVec.tokens : index.vectorize(extras[0]).tokens
    };
  }

  // -------------------- History, Artist Cooldown & Local Feedback --------------------

  function recordPlayed(track) {
    if (!track || isPodcastTrack(track)) return state;
    const id = track.id !== undefined && track.id !== null ? String(track.id) : '';
    const title = String(track.title || '').trim();
    const key = id || normalizeTitleKey(title);
    if (!key) return state;

    // 1. Update recentlyPlayedIds (newest at end, bounded by historySize)
    state.recentlyPlayedIds = state.recentlyPlayedIds.filter(existing => existing !== key);
    state.recentlyPlayedIds.push(key);
    const maxHist = Math.max(4, Number(CONFIG.historySize) || 20);
    if (state.recentlyPlayedIds.length > maxHist) {
      state.recentlyPlayedIds = state.recentlyPlayedIds.slice(-maxHist);
    }

    // 2. Update artist cooldown ring (store newest first so index 0 is last played artist)
    const artistKey = getPrimaryArtistKey(track);
    if (artistKey) {
      state.recentArtists.unshift(artistKey);
      if (state.recentArtists.length > 8) {
        state.recentArtists = state.recentArtists.slice(0, 8);
      }
    }

    // 3. Record track metadata & play counts
    const canonTitle = normalizeTitleKey(title);
    state.recentMeta = state.recentMeta.filter(m => m && m.id !== key);
    state.recentMeta.push({ id: key, canonTitle, artistKey, playedAt: Date.now() });
    if (state.recentMeta.length > maxHist) {
      state.recentMeta = state.recentMeta.slice(-maxHist);
    }

    state.playCounts[key] = (state.playCounts[key] || 0) + 1;
    state.totalTransitions = (state.totalTransitions || 0) + 1;

    saveState();
    return state;
  }

  function adjustTagAffinity(track, delta) {
    if (!track || !delta) return;
    const ac = extractAcousticsAndMood(track);
    const updates = [];
    if (ac.mood) updates.push([`mood:${ac.mood}`, delta * 1.1]);
    if (ac.vibeCategory && ac.vibeCategory !== ac.mood) updates.push([`mood:${ac.vibeCategory}`, delta * 0.9]);
    if (ac.genre) updates.push([`genre:${ac.genre}`, delta * 1.0]);
    if (ac.language) updates.push([`lang:${ac.language}`, delta * 0.85]);
    if (ac.tempoTag) updates.push([`tempo:${ac.tempoTag}`, delta * 0.5]);
    const artKey = getPrimaryArtistKey(track);
    if (artKey) updates.push([`artist:${artKey}`, delta * 0.7]);

    for (const [tag, change] of updates) {
      const next = (state.tagAffinity[tag] || 0) + change;
      // Bounded clamped weight in [-1.5, +1.5]
      state.tagAffinity[tag] = Math.max(-1.5, Math.min(1.5, Number(next.toFixed(4))));
    }
  }

  function pushPositiveSeed(track) {
    if (!track || !track.title || isPodcastTrack(track)) return;
    const tid = String(track.id || track.title);
    state.positiveSeeds = (state.positiveSeeds || []).filter(s => String(s.id || s.title) !== tid);
    state.positiveSeeds.unshift({
      id: track.id || tid,
      title: track.title,
      artist: track.artist || '',
      album: track.album || '',
      language: extractLanguage(track),
      genre: track.genre || '',
      mood: track.mood || '',
      year: parseYear(track),
      duration: parseDuration(track),
      bpm: track.bpm,
      energy: track.energy
    });
    if (state.positiveSeeds.length > 10) {
      state.positiveSeeds = state.positiveSeeds.slice(0, 10);
    }
  }

  /**
   * Records local playback feedback (like, >70% completion, or <20s early skip).
   * @param {Object} track
   * @param {Object} info - { event: 'like'|'unlike'|'complete'|'skip'|'progress', listenedSeconds, totalDuration }
   */
  function recordFeedback(track, info = {}) {
    if (!track || isPodcastTrack(track)) return null;
    const tid = track.id !== undefined && track.id !== null ? String(track.id) : normalizeTitleKey(track.title);
    if (!tid) return null;

    const eventType = String(info.event || '').toLowerCase();
    const listenedSeconds = Number(info.listenedSeconds || 0);
    const totalDuration = Number(info.totalDuration || track.duration || 0);
    const ratio = totalDuration > 0 ? listenedSeconds / totalDuration : 0;

    let resolvedEvent = eventType;
    if (!resolvedEvent || resolvedEvent === 'auto' || resolvedEvent === 'progress') {
      if (ratio >= CONFIG.completionThresholdRatio || (totalDuration <= 40 && listenedSeconds >= 25)) {
        resolvedEvent = 'complete';
      } else if (listenedSeconds >= 0 && listenedSeconds < CONFIG.earlySkipMaxSeconds && totalDuration >= CONFIG.skipMinDurationSeconds) {
        resolvedEvent = 'skip';
      } else if (listenedSeconds >= 30) {
        resolvedEvent = 'engaged';
      } else {
        return null;
      }
    }

    const entry = state.trackFeedback[tid] || {
      boost: 0,
      skipPenalty: 0,
      likes: 0,
      completes: 0,
      skips: 0,
      updatedAt: Date.now()
    };

    if (resolvedEvent === 'like') {
      entry.boost = Math.min(1.2, entry.boost + 0.45);
      entry.skipPenalty = 0;
      entry.likes += 1;
      adjustTagAffinity(track, 0.24);
      pushPositiveSeed(track);
    } else if (resolvedEvent === 'unlike') {
      entry.boost = Math.max(0, entry.boost - 0.35);
      adjustTagAffinity(track, -0.10);
    } else if (resolvedEvent === 'complete') {
      entry.boost = Math.min(1.0, entry.boost + 0.30);
      entry.skipPenalty = Math.max(0, entry.skipPenalty - 0.35);
      entry.completes += 1;
      adjustTagAffinity(track, 0.16);
      pushPositiveSeed(track);
    } else if (resolvedEvent === 'engaged') {
      entry.boost = Math.min(0.8, entry.boost + 0.12);
      entry.skipPenalty = Math.max(0, entry.skipPenalty - 0.15);
      adjustTagAffinity(track, 0.06);
    } else if (resolvedEvent === 'skip') {
      entry.skipPenalty = Math.min(1.5, entry.skipPenalty + 0.65);
      entry.boost = Math.max(0, entry.boost - 0.15);
      entry.skips += 1;
      adjustTagAffinity(track, -0.18);
    }

    entry.updatedAt = Date.now();
    state.trackFeedback[tid] = entry;
    saveState();
    return { id: tid, event: resolvedEvent, entry };
  }

  function getFeedbackAdjustment(track) {
    if (!track) return 0;
    const tid = track.id !== undefined && track.id !== null ? String(track.id) : normalizeTitleKey(track.title);
    const entry = tid ? state.trackFeedback[tid] : null;
    const now = Date.now();

    let trackMod = 0;
    if (entry) {
      const ageHours = Math.max(0, (now - (entry.updatedAt || now)) / (1000 * 60 * 60));
      const decay = Math.exp(-ageHours / 36); // Smooth 36h decay so skips/boosts adapt over time
      trackMod += (entry.boost || 0) * decay;
      trackMod -= (entry.skipPenalty || 0) * decay;
    }

    // Also include external liked set & SpotifyEngine skippedTracks if available
    try {
      if (global.likedTrackIds && typeof global.likedTrackIds.has === 'function' && track.id && global.likedTrackIds.has(String(track.id))) {
        trackMod += 0.25;
      }
      const spProfile = global.SpotifyEngine?.getProfile?.();
      if (spProfile && Array.isArray(spProfile.skippedTracks) && track.id) {
        const spSkip = spProfile.skippedTracks.find(s => s && String(s.id) === String(track.id));
        if (spSkip) {
          const spAgeHours = Math.max(0, (now - (spSkip.skippedAt || now)) / (1000 * 60 * 60));
          if (spAgeHours < 24) trackMod -= 0.45 * (1 - spAgeHours / 24);
        }
      }
    } catch (e) {}

    // Aggregate learned vibe tag affinities (mood, genre, language, tempo, artist)
    const ac = extractAcousticsAndMood(track);
    let tagSum = 0;
    const tags = [
      ac.mood ? `mood:${ac.mood}` : '',
      ac.vibeCategory && ac.vibeCategory !== ac.mood ? `mood:${ac.vibeCategory}` : '',
      ac.genre ? `genre:${ac.genre}` : '',
      ac.language ? `lang:${ac.language}` : '',
      ac.tempoTag ? `tempo:${ac.tempoTag}` : '',
      getPrimaryArtistKey(track) ? `artist:${getPrimaryArtistKey(track)}` : ''
    ].filter(Boolean);

    for (const tag of tags) {
      tagSum += (state.tagAffinity[tag] || 0) * 0.25;
    }

    return Math.max(-1.2, Math.min(1.2, trackMod + tagSum));
  }

  function getArtistCooldownPenalty(track, recentArtistsOverride = null) {
    const candArt = getPrimaryArtistKey(track);
    if (!candArt) return 0;

    const windowSize = Math.max(1, Number(CONFIG.artistCooldownWindow) || 3);
    const penalties = CONFIG.artistCooldownPenalties || [0.55, 0.36, 0.22];
    const sourceList = Array.isArray(recentArtistsOverride) && recentArtistsOverride.length > 0
      ? recentArtistsOverride
      : (state.recentArtists || []);

    const recentSlice = sourceList.slice(0, windowSize);
    for (let i = 0; i < recentSlice.length; i++) {
      const rArt = String(recentSlice[i] || '').toLowerCase().trim();
      if (rArt && (rArt === candArt || rArt.includes(candArt) || candArt.includes(rArt))) {
        return penalties[i] !== undefined ? penalties[i] : penalties[penalties.length - 1];
      }
    }
    return 0;
  }

  // -------------------- Anti-Repeat Filter with Oldest-50% Eviction --------------------

  function buildRecentHistoryOrder(externalHistory = []) {
    // Merge persisted state.recentlyPlayedIds + external session history (oldest -> newest)
    const ordered = [];
    const seen = new Set();

    const pushKey = (raw) => {
      if (!raw) return;
      const k = typeof raw === 'string' ? raw : (raw.id ? String(raw.id) : normalizeTitleKey(raw.title));
      if (!k) return;
      if (seen.has(k)) {
        // Move to newest
        const idx = ordered.indexOf(k);
        if (idx >= 0) ordered.splice(idx, 1);
      }
      seen.add(k);
      ordered.push(k);
    };

    (state.recentlyPlayedIds || []).forEach(pushKey);
    (Array.isArray(externalHistory) ? externalHistory : []).forEach(pushKey);

    const cap = Math.max(4, Number(CONFIG.historySize) || 20);
    return ordered.length > cap ? ordered.slice(-cap) : ordered;
  }

  function buildRecentArtistsOrder(currentTrack, externalHistory = []) {
    // Newest first!
    const ordered = [];
    const curArt = getPrimaryArtistKey(currentTrack);
    if (curArt) ordered.push(curArt);

    const ext = Array.isArray(externalHistory) ? [...externalHistory].reverse() : [];
    for (const h of ext) {
      if (h && typeof h === 'object') {
        const a = getPrimaryArtistKey(h);
        if (a) ordered.push(a);
      }
      if (ordered.length >= 6) break;
    }

    if (ordered.length < 6 && Array.isArray(state.recentArtists)) {
      for (const a of state.recentArtists) {
        if (a) ordered.push(a);
        if (ordered.length >= 6) break;
      }
    }
    return ordered.slice(0, CONFIG.artistCooldownWindow || 3);
  }

  /**
   * Excludes tracks in recentlyPlayedIds, active track, canonical reprises, podcasts, & blocked tracks.
   * When almost the entire catalog is played and 0 eligible tracks remain:
   * evicts ONLY the oldest 50% of history (never wiping all history at once) until candidates unlock.
   */
  function filterEligibleCandidates(candidates, options = {}) {
    const currentTrack = options.currentTrack || null;
    const externalHistory = options.history || [];
    const extraExcludeIds = options.excludeIds instanceof Set ? options.excludeIds : new Set(Array.isArray(options.excludeIds) ? options.excludeIds : []);
    const blockedArtists = Array.isArray(options.blockedArtists) ? options.blockedArtists.map(a => String(a).toLowerCase()) : [];
    const blockedTracks = new Set(Array.isArray(options.blockedTracks) ? options.blockedTracks.map(String) : []);
    const currentId = currentTrack && currentTrack.id !== undefined ? String(currentTrack.id) : '';
    const currentTitle = currentTrack ? currentTrack.title : '';
    const targetLanguage = options.targetLanguage ? String(options.targetLanguage).toLowerCase().trim() : '';

    // Pre-filter static invariants (podcast, empty, active track, blocked tracks/artists, canonical reprise of active track)
    const basePool = [];
    const seenBase = new Set();
    for (const cand of (candidates || [])) {
      if (!cand || isPodcastTrack(cand)) continue;
      const cid = cand.id !== undefined && cand.id !== null ? String(cand.id) : normalizeTitleKey(cand.title);
      if (!cid || seenBase.has(cid)) continue;
      if (currentId && cid === currentId) continue;
      if (currentTitle && isSameSongOrReprise(cand.title, currentTitle)) continue;
      if (extraExcludeIds.has(cid) || blockedTracks.has(cid)) continue;
      if (blockedArtists.length > 0) {
        const artLow = String(cand.artist || '').toLowerCase();
        if (blockedArtists.some(ba => ba && artLow.includes(ba))) continue;
      }
      if (cand.duration && cand.duration <= 30) continue;
      seenBase.add(cid);
      basePool.push(cand);
    }

    if (basePool.length === 0) {
      return { eligible: [], evictedCount: 0, remainingHistory: state.recentlyPlayedIds.slice() };
    }

    let workingHistory = buildRecentHistoryOrder(externalHistory);
    let evictedCount = 0;

    const filterByHistory = (histList, enforceLanguage = true) => {
      const histSet = new Set(histList);
      return basePool.filter(cand => {
        const cid = cand.id !== undefined && cand.id !== null ? String(cand.id) : normalizeTitleKey(cand.title);
        if (histSet.has(cid)) return false;
        if (enforceLanguage && targetLanguage && targetLanguage !== 'unknown') {
          const cLang = extractLanguage(cand);
          if (cLang && cLang !== targetLanguage) {
            const curArt = getPrimaryArtistKey(currentTrack);
            const cArt = getPrimaryArtistKey(cand);
            if (!curArt || !cArt || curArt !== cArt) return false;
          }
        }
        return true;
      });
    };

    let eligible = filterByHistory(workingHistory, true);

    // If strict language + full history yielded 0, check cross-language before evicting history
    if (eligible.length === 0 && targetLanguage) {
      eligible = filterByHistory(workingHistory, false);
    }

    // Catalog exhaustion guard: evict ONLY the oldest 50% of recentlyPlayedIds iteratively
    while (eligible.length === 0 && workingHistory.length > 1) {
      const drop = Math.max(1, Math.ceil(workingHistory.length * CONFIG.evictFraction));
      workingHistory = workingHistory.slice(drop);
      evictedCount += drop;
      eligible = filterByHistory(workingHistory, Boolean(targetLanguage));
      if (eligible.length === 0 && targetLanguage) {
        eligible = filterByHistory(workingHistory, false);
      }
    }

    // Last-resort if still 1 item left in workingHistory and catalog has size <= 2
    if (eligible.length === 0 && workingHistory.length === 1) {
      evictedCount += 1;
      workingHistory = [];
      eligible = basePool;
    }

    // Persist 50% eviction back to state.recentlyPlayedIds so the buffer doesn't immediately lock again
    if (evictedCount > 0 && options.mutateState !== false) {
      state.recentlyPlayedIds = workingHistory.slice();
      saveState();
    }

    return {
      eligible,
      evictedCount,
      remainingHistory: workingHistory
    };
  }

  // -------------------- Cosine Scoring & Top-K Weighted Selection --------------------

  function scoreCandidates(seedTrack, candidates, options = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return [];

    const corpus = seedTrack ? [seedTrack, ...candidates] : [...candidates];
    if (Array.isArray(options.corpus)) {
      corpus.push(...options.corpus);
    }

    const index = buildTfIdfIndex(corpus);
    const seedComposite = buildCompositeSeedVector(seedTrack, index, state.positiveSeeds);
    const seedPrimary = seedTrack ? index.vectorize(seedTrack) : seedComposite;
    const recentArtists = buildRecentArtistsOrder(seedTrack, options.history || []);
    const recentSet = new Set(buildRecentHistoryOrder(options.history || []));
    const bw = CONFIG.blendWeights;

    const scored = candidates.map((cand) => {
      const candVec = index.vectorize(cand);
      const cid = String(cand.id || normalizeTitleKey(cand.title));

      // Cosine similarity against composite seed (active track + recent positive tracks)
      const compVibeSim = seedComposite ? cosineSimilaritySparse(seedComposite.vibeVec, candVec.vibeVec) : 0;
      const primVibeSim = seedPrimary ? cosineSimilaritySparse(seedPrimary.vibeVec, candVec.vibeVec) : compVibeSim;
      const vibeSim = primVibeSim * 0.65 + compVibeSim * 0.35;

      const audioSim = seedComposite ? cosineSimilarityDense(seedComposite.audioVec, candVec.audioVec) : 0;
      const metaSim = seedComposite ? cosineSimilaritySparse(seedComposite.metaVec, candVec.metaVec) : 0;

      // Vibe compatibility guard (prevents dance/mass abruptly following sad ballads in autoplay unless forced)
      let vibeBoundaryPenalty = 0;
      const ve = global.VibeEngine;
      if (seedTrack && ve && typeof ve.detectVibeCategory === 'function' && typeof ve.isVibeCompatible === 'function') {
        const sVibe = ve.detectVibeCategory(seedTrack);
        const cVibe = ve.detectVibeCategory(cand);
        if (!ve.isVibeCompatible(sVibe, cVibe, true)) {
          vibeBoundaryPenalty = 0.45;
        }
      }

      // Controlled Discovery bonus: boost tracks with low/zero playCount & unseen in session
      const playsInSession = state.playCounts[cid] || 0;
      const discoveryScore = recentSet.has(cid)
        ? 0.0
        : (playsInSession === 0 ? 1.0 : 1.0 / (1 + playsInSession));

      const feedbackScore = getFeedbackAdjustment(cand); // [-1.2 .. +1.2]
      const artistCooldownPenalty = options.disableArtistCooldown ? 0 : getArtistCooldownPenalty(cand, recentArtists);

      const totalScore =
        bw.vibeTfIdfCosine * vibeSim +
        bw.acousticCosine * audioSim +
        bw.metadataCosine * metaSim +
        bw.userFeedback * feedbackScore +
        bw.discovery * discoveryScore -
        artistCooldownPenalty -
        vibeBoundaryPenalty;

      return {
        track: cand,
        score: totalScore,
        breakdown: {
          vibeSim,
          audioSim,
          metaSim,
          feedbackScore,
          discoveryScore,
          artistCooldownPenalty,
          vibeBoundaryPenalty
        }
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  /**
   * Picks stochastically from the top 6-8 candidates using softmax score-weighted sampling.
   */
  function selectWeightedTopK(scoredCandidates, options = {}) {
    if (!Array.isArray(scoredCandidates) || scoredCandidates.length === 0) return null;
    if (scoredCandidates.length === 1) return scoredCandidates[0];

    const minK = Math.max(1, Number(options.topKMin ?? CONFIG.topKMin) || 6);
    const maxK = Math.max(minK, Number(options.topKMax ?? CONFIG.topKMax) || 8);
    // Use ~7 (within 6-8) capped at available candidates
    const targetK = options.k || Math.min(scoredCandidates.length, Math.min(maxK, Math.max(minK, 7)));
    const pool = scoredCandidates.slice(0, Math.min(targetK, scoredCandidates.length));

    const temp = Math.max(0.03, Number(options.temperature ?? CONFIG.samplingTemperature) || 0.16);
    const maxScore = pool[0].score;
    const weights = pool.map((item, idx) => {
      // Softmax over score difference + mild rank decay so rank #1-3 carry strong probability while #4-8 still trigger freshness
      const expScore = Math.exp((item.score - maxScore) / temp);
      const rankPrior = 1 / (1 + idx * 0.12);
      return Math.max(1e-6, expScore * rankPrior);
    });

    const totalWeight = weights.reduce((acc, w) => acc + w, 0);
    const rng = typeof options.randomFn === 'function' ? options.randomFn : Math.random;
    let r = rng() * totalWeight;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) return pool[i];
    }
    return pool[0];
  }

  /**
   * Main Recommendation Entrypoint for Autoplay & Next-Song Selection
   */
  function recommendNextTrack(seedTrack, candidates, options = {}) {
    if (!candidates || candidates.length === 0) return null;
    if (seedTrack && isPodcastTrack(seedTrack)) return null;

    const taste = options.taste || (global.ProfileManager?.getUserTaste?.()) || null;
    const filterRes = filterEligibleCandidates(candidates, {
      currentTrack: seedTrack,
      history: options.history || (global.AudioPlayer?.history) || [],
      excludeIds: options.excludeIds,
      blockedArtists: options.blockedArtists || taste?.blockedArtists || [],
      blockedTracks: options.blockedTracks || taste?.blockedTracks || [],
      targetLanguage: options.targetLanguage || (seedTrack ? extractLanguage(seedTrack) : ''),
      mutateState: options.mutateState !== false
    });

    if (filterRes.eligible.length === 0) return null;

    const scored = scoreCandidates(seedTrack, filterRes.eligible, {
      history: options.history || (global.AudioPlayer?.history) || [],
      corpus: options.corpus || candidates
    });

    const chosen = options.deterministic
      ? scored[0]
      : selectWeightedTopK(scored, {
          topKMin: options.topKMin,
          topKMax: options.topKMax,
          k: options.k,
          temperature: options.temperature,
          randomFn: options.randomFn
        });

    if (!chosen || !chosen.track) return null;

    const track = chosen.track;
    const bd = chosen.breakdown;
    const fitPct = Math.round(Math.min(99, Math.max(60, (bd.vibeSim * 0.65 + bd.audioSim * 0.35) * 100)));
    const ac = extractAcousticsAndMood(track);
    if (!track._vibeWhy) {
      if (bd.vibeSim >= 0.55) {
        track._vibeWhy = `${ac.mood ? ac.mood[0].toUpperCase() + ac.mood.slice(1) : 'Vibe'} TF-IDF match (${fitPct}% cosine fit)`;
      } else {
        track._vibeWhy = `Smart discovery blend (${fitPct}% vibe fit)`;
      }
    }

    return {
      track,
      score: chosen.score,
      breakdown: bd,
      topCandidates: scored.slice(0, 8),
      evictedCount: filterRes.evictedCount,
      remainingHistorySize: filterRes.remainingHistory.length
    };
  }

  /**
   * Builds a diversified sequence of recommendations (e.g. for Vibe Radio Queue seeding)
   * using iterative weighted top-K selection + simulated artist cooldown so queues aren't repetitive.
   */
  function recommendQueue(seedTrack, candidates, count = 18, options = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return [];
    const results = [];
    const rollingExclude = new Set(options.excludeIds instanceof Set ? options.excludeIds : []);
    if (seedTrack?.id) rollingExclude.add(String(seedTrack.id));
    const rollingArtists = buildRecentArtistsOrder(seedTrack, options.history || []);
    const rollingCanon = new Set();
    if (seedTrack?.title) {
      const c = normalizeTitleKey(seedTrack.title);
      if (c) rollingCanon.add(c);
    }

    const taste = options.taste || (global.ProfileManager?.getUserTaste?.()) || null;
    const filterRes = filterEligibleCandidates(candidates, {
      currentTrack: seedTrack,
      history: options.history || (global.AudioPlayer?.history) || [],
      excludeIds: rollingExclude,
      blockedArtists: taste?.blockedArtists || [],
      blockedTracks: taste?.blockedTracks || [],
      targetLanguage: options.targetLanguage || (seedTrack ? extractLanguage(seedTrack) : ''),
      mutateState: false
    });

    const pool = [...filterRes.eligible];
    let activeAnchor = seedTrack;

    while (results.length < count && pool.length > 0) {
      const remainingPool = pool.filter(cand => {
        const cid = String(cand.id || normalizeTitleKey(cand.title));
        const canon = normalizeTitleKey(cand.title);
        if (rollingExclude.has(cid)) return false;
        if (canon && rollingCanon.has(canon)) return false;
        return true;
      });
      if (remainingPool.length === 0) break;

      const scored = scoreCandidates(activeAnchor, remainingPool, {
        history: options.history || [],
        corpus: candidates,
        disableArtistCooldown: true
      }).map(item => {
        const penalty = getArtistCooldownPenalty(item.track, rollingArtists);
        return {
          ...item,
          score: item.score - penalty
        };
      }).sort((a, b) => b.score - a.score);

      const picked = selectWeightedTopK(scored, {
        topKMin: Math.min(6, scored.length),
        topKMax: Math.min(8, scored.length),
        temperature: options.temperature ?? 0.14
      });
      if (!picked || !picked.track) break;

      const t = picked.track;
      results.push(t);
      rollingExclude.add(String(t.id || normalizeTitleKey(t.title)));
      const tCanon = normalizeTitleKey(t.title);
      if (tCanon) rollingCanon.add(tCanon);
      const tArt = getPrimaryArtistKey(t);
      if (tArt) {
        rollingArtists.unshift(tArt);
        if (rollingArtists.length > 6) rollingArtists.pop();
      }
      // Smoothly anchor next pick between original seed & newly picked track
      if (results.length % 3 === 0) activeAnchor = t;
    }

    return results;
  }

  /**
   * Queue shuffle selector respecting anti-repeat history, artist cooldown, and top-K cosine similarity.
   */
  function pickNextShuffledIndex(queue, currentIndex, history = []) {
    if (!Array.isArray(queue) || queue.length <= 1) return 0;
    const currentTrack = (currentIndex >= 0 && currentIndex < queue.length) ? queue[currentIndex] : null;
    const candidates = queue
      .map((t, idx) => ({ t, idx }))
      .filter(({ t, idx }) => idx !== currentIndex && t && !isPodcastTrack(t));

    if (candidates.length === 0) return (currentIndex + 1) % queue.length;

    const indexByTrack = new Map();
    candidates.forEach(({ t, idx }) => {
      const k = String(t.id || `${t.title || ''}::${idx}`);
      if (!indexByTrack.has(k)) indexByTrack.set(k, idx);
    });

    const res = recommendNextTrack(
      currentTrack,
      candidates.map(c => c.t),
      { history, mutateState: true, targetLanguage: '' }
    );
    if (res && res.track) {
      const k = String(res.track.id || `${res.track.title || ''}::${queue.indexOf(res.track)}`);
      if (indexByTrack.has(k)) return indexByTrack.get(k);
      const exactIdx = queue.indexOf(res.track);
      if (exactIdx >= 0 && exactIdx !== currentIndex) return exactIdx;
    }
    return (currentIndex + 1) % queue.length;
  }

  function clearHistory() {
    state = createEmptyState();
    saveState();
  }

  function getStats() {
    const fbEntries = Object.values(state.trackFeedback || {});
    const boostedTracks = fbEntries.filter(f => (f?.boost || 0) > 0 || (f?.likes || 0) > 0 || (f?.completes || 0) > 0).length;
    const penalizedTracks = fbEntries.filter(f => (f?.skipPenalty || 0) > 0 || (f?.skips || 0) > 0).length;
    const poolSize = (typeof global !== 'undefined' && Array.isArray(global.MasterSongCatalog) && global.MasterSongCatalog.length > 0)
      ? global.MasterSongCatalog.length
      : ((typeof global !== 'undefined' && Array.isArray(global.AllSongPool)) ? global.AllSongPool.length : 0);
    return {
      historySize: CONFIG.historySize,
      catalogSize: Math.max(lastCatalogSize, poolSize),
      recentlyPlayedCount: state.recentlyPlayedIds.length,
      recentlyPlayedIds: [...state.recentlyPlayedIds],
      recentArtists: [...state.recentArtists],
      positiveSeedsCount: (state.positiveSeeds || []).length,
      trackedFeedbackCount: fbEntries.length,
      boostedTracks,
      penalizedTracks,
      topTagAffinities: Object.entries(state.tagAffinity || {})
        .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
        .slice(0, 12)
    };
  }

  const Recommender = {
    configure,
    getConfig,
    reloadForProfile,
    clearHistory,
    getStats,
    getRecentlyPlayedIds: () => [...state.recentlyPlayedIds],
    getRecentArtists: () => [...state.recentArtists],
    recordPlayed,
    recordFeedback,
    extractTrackTokens,
    buildTfIdfIndex,
    buildFeatureVector,
    cosineSimilaritySparse,
    cosineSimilarityDense,
    filterEligibleCandidates,
    scoreCandidates,
    selectWeightedTopK,
    recommendNextTrack,
    recommendQueue,
    pickNextShuffledIndex,
    getFeedbackAdjustment,
    getArtistCooldownPenalty,
    normalizeTitleKey,
    isSameSongOrReprise
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Recommender;
  }
  global.Recommender = Recommender;
  global.OmonkRecommender = Recommender;

})(typeof window !== 'undefined' ? window : globalThis);
