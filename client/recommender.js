/**
 * Omonk Spotify Recommendation Engine, adapting feature-cosine and nearest-neighbor ideas from
 * https://github.com/virajbhutada/music-recommendation-system
 * -----------------------------------------------------------------------------------------
 * Pure client-side JavaScript implementation. The linked reference includes a fixed
 * meditation/relaxation catalog, so Omonk applies its cosine and neighbor-scoring approach
 * to the live language-filtered catalog instead of importing that dataset.
 *
 * Core Pipeline:
 *  1. 12-Feature Acoustic & Audio Matrix:
 *     [acousticness, danceability, duration_ms, energy, instrumentalness, key,
 *      liveness, loudness, mode, speechiness, tempo, valence]
 *     Uses explicit Spotify-style values when available, or deterministic musical + composer +
 *     keyword acoustic inference for real catalog tracks.
 *  2. StandardScaler + 8-Component Orthogonal PCA (Jacobi Eigen-Decomposition):
 *     Z-score standardizes continuous features across the active catalog and projects onto the top 8
 *     orthogonal principal components (capturing ~95%+ acoustic variance cleanly in <1ms).
 *  3. Sublinear N-Gram (1..6) TF-IDF Vectorizer Stacked Horizontally (hstack([X_pca, X_names_sparse])):
 *     Computes sublinear TF (1 + ln(tf)) * smooth IDF over word & character (3..6) n-grams from
 *     track titles/artists/albums + weighted vibe/taste tokens (mood, genre, language, tempo),
 *     horizontally stacked with the L2-normalized PCA subspace.
 *  4. Dual Content-Based Metrics (Cosine Similarity + Pairwise Euclidean RBF Distance):
 *     Evaluates both cosine similarity and Gaussian RBF Euclidean proximity in PCA space.
 *  5. Session Ratings Classifier Ensemble (KNN + Decision-Tree Feature Splits):
 *     Tracks implicit/explicit 1-10 ratings (like=10, complete>=70%=9, engaged>=30s=7.5, early skip=2),
 *     predicts candidate rating via K-Nearest Neighbors (k=7) in stacked [X_pca, X_names_sparse]
 *     space and non-linear feature-split tree rules.
 *  6. Strict Anti-Repeat & Feedback Controls:
 *     - Persistent recentlyPlayedIds buffer (default 20) in localStorage + IndexedDB mirror
 *     - Oldest-50% eviction on catalog exhaustion (never blind reset)
 *     - 3-song primary artist cooldown penalty
 *     - Score-weighted probabilistic sampling across top 6-8 candidates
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
    samplingTemperature: 0.15,    // Softmax temperature for top-K weighted selection
    completionThresholdRatio: 0.70, // >=70% played counts as positive completion
    earlySkipMaxSeconds: 20,      // <20s skip triggers negative feedback penalty
    skipMinDurationSeconds: 25,   // Ignore early-skip detection for ultra-short clips
    positiveSeedDecay: 0.65,      // Recency decay across recent liked/completed seed tracks
    activeSeedRatio: 0.66,        // Weight of current track vs composite positive session seeds
    pcaComponents: 8,             // Number of PCA components (matches PCA(n_components=8))
    knnNeighbors: 7,              // KNeighborsClassifier neighbor window (matches range 1..10)
    ngramMin: 3,                  // Character n-gram lower bound within (1,6) range
    ngramMax: 6,                  // Character n-gram upper bound within (1,6) range
    // Vibe/taste attributes weighted significantly higher than single-value attributes
    fieldWeights: {
      mood: 2.6,
      genre: 2.35,
      language: 2.2,
      tempoTag: 1.3,
      artist: 0.90,
      album: 0.60,
      titleNgram: 1.05,
      eraDecade: 0.55,
      eraBucket50: 0.30,
      playsBucket: 0.30,
      durationBucket: 0.25
    },
    // Blend weights: Stacked TF-IDF Cosine + PCA Cosine/Euclidean + KNN Rating + Tree Ensemble + Feedback
    blendWeights: {
      vibeTfIdfCosine: 0.30,
      namesNgramCosine: 0.12,
      acousticCosine: 0.20,
      euclideanRbf: 0.15,
      knnRatingScore: 0.11,
      treeEnsemble: 0.06,
      metaTfIdfCosine: 0.04,
      userFeedback: 0.10,
      discovery: 0.06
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
  let lastPcaComponents = CONFIG.pcaComponents;
  let lastTfidfVocabSize = 0;

  function getStorageKey() {
    if (global.ProfileManager && typeof global.ProfileManager.getStorageKey === 'function') {
      return global.ProfileManager.getStorageKey('recommender_state_v1');
    }
    return 'lossless_recommender_state_v1';
  }

  function createEmptyState() {
    return {
      recentlyPlayedIds: [],
      recentArtists: [],          // Up to last 8 primary artist keys (newest first)
      recentMeta: [],             // [{ id, canonTitle, artistKey, playedAt }]
      trackFeedback: {},          // { [id]: { boost, skipPenalty, likes, completes, skips, rating, updatedAt } }
      trackRatings: {},           // { [id]: { track, rating (1..10), updatedAt } }
      tagAffinity: {},            // { [tag]: number } positive/negative weight for mood/genre/lang/artist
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
            if (parsed.trackRatings && typeof parsed.trackRatings === 'object') base.trackRatings = parsed.trackRatings;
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
    if (entries.length > 250) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      state.trackFeedback = Object.fromEntries(entries.slice(0, 200));
    }
    const rEntries = Object.entries(state.trackRatings || {});
    if (rEntries.length > 140) {
      rEntries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      state.trackRatings = Object.fromEntries(rEntries.slice(0, 100));
    }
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

  (function hydrateFromIndexedDB() {
    try {
      if (typeof indexedDB === 'undefined') return;
      const key = getStorageKey();
      const existingRaw = (typeof global.localStorage !== 'undefined') ? global.localStorage.getItem(key) : null;
      if (existingRaw !== null) return;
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
          const getReq = tx.objectStore(IDB_STORE).get(key);
          getReq.onsuccess = () => {
            const row = getReq.result;
            const liveRaw = (typeof global.localStorage !== 'undefined') ? global.localStorage.getItem(key) : null;
            if (liveRaw === null && row && row.value && state.recentlyPlayedIds.length === 0) {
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

  // -------------------- Metadata & Acoustic Normalization Helpers --------------------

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

  function normalizeTitleWords(title) {
    if (!title) return '';
    return String(title)
      .toLowerCase()
      .replace(/\(from\s+["']?.*?["']?\)/gi, ' ')
      .replace(/[\(\[].*?[\)\]]/g, ' ')
      .replace(/\b(remastered|re-mastered|original motion picture soundtrack|ost|full video|lyrical|lyrics|audio|video song|version|reprise|male|female|duet|explicit|album version|radio edit|unplugged|acoustic|slowed|reverb|lofi|lo-fi)\b/gi, ' ')
      .replace(/[^a-z0-9\u0B80-\u0BFF\u0900-\u097F\u0C00-\u0C7F\u0D00-\u0D7F\u0A00-\u0A7F\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanDisplayText(str) {
    if (!str) return '';
    return String(str)
      .toLowerCase()
      .replace(/\(from\s+["']?.*?["']?\)/gi, ' ')
      .replace(/\b(original motion picture soundtrack|full video|lyrical|official|audio|video song|lossless)\b/gi, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isSameSongOrReprise(titleA, titleB) {
    if (!titleA || !titleB) return false;
    const ca = normalizeTitleKey(titleA);
    const cb = normalizeTitleKey(titleB);
    if (!ca || !cb) return false;
    if (ca === cb) return true;
    const wa = normalizeTitleWords(titleA);
    const wb = normalizeTitleWords(titleB);
    if (!wa || !wb) return false;
    if (wa === wb) return true;
    const aNum = wa.match(/(\d+)$/);
    const bNum = wb.match(/(\d+)$/);
    if (aNum && bNum && aNum[1] !== bNum[1]) return false;
    if (wb.length >= 6 && (wa.startsWith(wb + ' ') || wa.endsWith(' ' + wb) || wa.includes(' ' + wb + ' '))) return true;
    if (wa.length >= 6 && (wb.startsWith(wa + ' ') || wb.endsWith(' ' + wa) || wb.includes(' ' + wa + ' '))) return true;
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
      .split(/[,&;\/]|(?:\s+(?:feat\.?|ft\.?|x|with)\s+)/i)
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

  // Deterministic lightweight hash [0..1] for micro acoustic variation across sparse tracks
  function hashFraction(seedStr) {
    const s = String(seedStr || '');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 1000) / 1000;
  }

  // Musical priors for composers & artist archetypes when raw Spotify audio features are absent
  const COMPOSER_PRIORS = [
    { re: /\banirudh\b/i, energy: 0.78, danceability: 0.76, tempo: 126, loudness: -4.8, acousticness: 0.18, valence: 0.66 },
    { re: /\ba\.?\s*r\.?\s*rahman\b/i, energy: 0.61, danceability: 0.62, tempo: 108, loudness: -6.8, acousticness: 0.44, instrumentalness: 0.14, valence: 0.56 },
    { re: /\bilai?yaraaja\b/i, energy: 0.48, danceability: 0.50, tempo: 96, loudness: -8.5, acousticness: 0.66, instrumentalness: 0.18, valence: 0.58 },
    { re: /\bharris\s*jayaraj\b/i, energy: 0.64, danceability: 0.66, tempo: 112, loudness: -6.2, acousticness: 0.40, valence: 0.62 },
    { re: /\byuvan/i, energy: 0.58, danceability: 0.60, tempo: 102, loudness: -6.9, acousticness: 0.42, valence: 0.45 },
    { re: /\bsanthosh\s*narayanan\b/i, energy: 0.66, danceability: 0.65, tempo: 110, loudness: -6.0, acousticness: 0.36, valence: 0.54 },
    { re: /\bg\.?\s*v\.?\s*prakash\b/i, energy: 0.60, danceability: 0.62, tempo: 105, loudness: -6.5, acousticness: 0.44, valence: 0.55 },
    { re: /\bthaman|devi\s*sri\s*prasad|\bdsp\b/i, energy: 0.80, danceability: 0.80, tempo: 128, loudness: -4.5, acousticness: 0.15, valence: 0.72 },
    { re: /\bsai\s*abhyankkar\b/i, energy: 0.70, danceability: 0.74, tempo: 118, loudness: -5.4, acousticness: 0.30, valence: 0.70 },
    { re: /\bsushin\s*shyam\b/i, energy: 0.69, danceability: 0.72, tempo: 116, loudness: -5.6, acousticness: 0.25, valence: 0.58 },
    { re: /\barijit|\bpritam|\bshreya|\bsid\s*sriram|\bpradeep\s*kumar|\bchinmayi|\bjustin\s*prabhakaran|\bsean\s*roldan/i, energy: 0.49, danceability: 0.54, tempo: 94, loudness: -7.6, acousticness: 0.60, valence: 0.48 },
    { re: /\basal\s*kolaar|\bpaal\s*dabba|\barivu|\bhiphop\s*tamizha|\bsvdp|\bofRo|\bhanumankind|\bdivine|\braftaar/i, energy: 0.80, danceability: 0.82, tempo: 124, loudness: -4.6, acousticness: 0.14, speechiness: 0.28, valence: 0.65 },
    { re: /\bthe\s*weeknd|\bdua\s*lipa|\bdiljit|\bkaran\s*aujla|\bbad\s*bunny/i, energy: 0.75, danceability: 0.79, tempo: 120, loudness: -5.0, acousticness: 0.16, valence: 0.63 },
    { re: /\bbillie\s*eilish|\btaylor\s*swift/i, energy: 0.52, danceability: 0.61, tempo: 104, loudness: -7.2, acousticness: 0.45, valence: 0.46 }
  ];

  function extractAcousticsAndMood(track) {
    const ve = global.VibeEngine;
    const sp = global.SpotifyEngine;

    let bpm = Number(track?.bpm || track?.audioFeatures?.tempo || track?.tempo);
    if (!Number.isFinite(bpm) || bpm <= 0) bpm = NaN;
    let energy = track?.energy !== undefined ? Number(track.energy) : Number(track?.audioFeatures?.energy);
    if (!Number.isFinite(energy) || energy < 0 || energy > 1) energy = NaN;

    let mood = String(track?.mood || track?.vibe || '').toLowerCase().trim();
    let genre = String(track?.genre || track?.category || '').toLowerCase().trim();
    let tempoTag = typeof track?.tempo === 'string' ? track.tempo.toLowerCase().trim() : '';

    if (ve && typeof ve.inferAcoustics === 'function') {
      const ac = ve.inferAcoustics(track);
      if (isNaN(bpm) && ac?.bpm > 0) bpm = ac.bpm;
      if (isNaN(energy) && ac?.energy >= 0 && ac?.energy <= 1) energy = ac.energy;
      if (!mood && ac?.mood) mood = ac.mood;
      if (!genre && ac?.genre) genre = ac.genre;
      if (!tempoTag && ac?.tempo) tempoTag = ac.tempo;
    }

    const spFeat = (sp && typeof sp.deriveAcousticFeatures === 'function' && track)
      ? sp.deriveAcousticFeatures(track)
      : null;

    const vibeCategory = (ve && typeof ve.detectVibeCategory === 'function')
      ? ve.detectVibeCategory(track)
      : (mood || 'melodic');

    const rawText = `${track?.title || ''} ${track?.artist || ''} ${track?.album || ''} ${track?.mood || ''} ${track?.genre || ''}`.toLowerCase();
    const prior = COMPOSER_PRIORS.find(p => p.re.test(track?.artist || ''));
    const durSec = parseDuration(track);

    const hasExplicitBpm = Number.isFinite(Number(track?.bpm || track?.audioFeatures?.tempo)) && Number(track?.bpm || track?.audioFeatures?.tempo) > 0;
    const hasExplicitEnergy = Number.isFinite(Number(track?.energy)) && Number(track?.energy) >= 0 && Number(track?.energy) <= 1;

    let finalBpm = Number.isFinite(bpm) ? bpm : (prior?.tempo || spFeat?.tempoBpm || 106);
    let finalEnergy = Number.isFinite(energy) ? energy : (prior?.energy ?? spFeat?.energy ?? 0.58);
    let finalValence = Number.isFinite(Number(track?.valence)) ? Number(track.valence) : (prior?.valence ?? spFeat?.valence ?? 0.55);
    let finalDance = Number.isFinite(Number(track?.danceability)) ? Number(track.danceability) : (prior?.danceability ?? spFeat?.danceability ?? 0.64);
    let finalAcoustic = Number.isFinite(Number(track?.acousticness)) ? Number(track.acousticness) : (prior?.acousticness ?? spFeat?.acousticness ?? 0.36);

    // Additional Spotify-style 12-feature dimensions (Working_Notebook.ipynb & virajbhutada/music-recommendation-system)
    const explicitGain = Number(track?.gain);
    const gainDerivedLoudness = (track?.gain !== undefined && track?.gain !== null && track?.gain !== '' && Number.isFinite(explicitGain))
      ? Math.max(-24, Math.min(-1, -14 - explicitGain))
      : NaN;
    let loudness = (track?.loudness !== undefined && track?.loudness !== null && track?.loudness !== '' && Number.isFinite(Number(track?.loudness)))
      ? Number(track.loudness)
      : (Number.isFinite(gainDerivedLoudness) ? gainDerivedLoudness : (prior?.loudness ?? (-11 + finalEnergy * 6.5)));
    let instrumentalness = Number.isFinite(Number(track?.instrumentalness))
      ? Number(track.instrumentalness)
      : (/\b(bgm|theme|instrumental|ost|score|teaser|interlude)\b/i.test(rawText) || durSec <= 95 ? 0.55 : (prior?.instrumentalness ?? 0.04));
    let liveness = Number.isFinite(Number(track?.liveness))
      ? Number(track.liveness)
      : (/\b(live|concert|stage|mtv|unplugged|session)\b/i.test(rawText) ? 0.65 : 0.14);
    let speechiness = Number.isFinite(Number(track?.speechiness))
      ? Number(track.speechiness)
      : (/\b(rap|hip\s*hop|cypher|freestyle|drill|spoken)\b/i.test(rawText) ? 0.28 : (prior?.speechiness ?? 0.06));
    const key = Number.isFinite(Number(track?.key)) ? Number(track.key) : Math.floor(hashFraction(track?.title || track?.id) * 12);
    const mode = Number.isFinite(Number(track?.mode)) ? Number(track.mode) : (vibeCategory === 'sad' || vibeCategory === 'mass' ? 0 : 1);

    // Blend composer priors smoothly if track lacked explicit numeric features
    if (prior) {
      if (!hasExplicitBpm) finalBpm = finalBpm * 0.55 + prior.tempo * 0.45;
      if (!hasExplicitEnergy) finalEnergy = finalEnergy * 0.55 + prior.energy * 0.45;
      if (track?.danceability === undefined) finalDance = finalDance * 0.55 + prior.danceability * 0.45;
      if (track?.acousticness === undefined) finalAcoustic = finalAcoustic * 0.55 + prior.acousticness * 0.45;
      if (track?.valence === undefined) finalValence = finalValence * 0.6 + prior.valence * 0.4;
    }

    // Refine structural cues when lyrics/tags are purely chart metadata
    if (/\b(theme|bgm|revenge|roar|jailer|leo|vikram|mass|power)\b/i.test(rawText)) {
      if (!hasExplicitEnergy) finalEnergy = Math.max(finalEnergy, 0.78);
      if (!hasExplicitBpm) finalBpm = Math.max(finalBpm, 120);
      loudness = Math.max(loudness, -5.2);
    }
    if (/\b(unplugged|acoustic|flute|violin|lullaby|piano|solo)\b/i.test(rawText)) {
      finalAcoustic = Math.max(finalAcoustic, 0.68);
      if (!hasExplicitEnergy) finalEnergy = Math.min(finalEnergy, 0.48);
    }
    if (/\b(sad|pathos|cry|tears|valikudhu|kanne|uyir|alone|pain|pirivu)\b/i.test(rawText)) {
      finalValence = Math.min(finalValence, 0.36);
      if (!hasExplicitBpm) finalBpm = Math.min(finalBpm, 92);
    }

    // Tiny deterministic spread so tracks without explicit tags don't collapse to identical covariance
    const jitter = (hashFraction(track?.id || track?.title) - 0.5) * 0.015;
    finalEnergy = Math.min(1, Math.max(0.05, finalEnergy + (hasExplicitEnergy ? 0 : jitter)));
    finalValence = Math.min(1, Math.max(0.05, finalValence + jitter * 0.8));
    finalDance = Math.min(1, Math.max(0.05, finalDance - jitter * 0.6));

    if (!tempoTag) {
      tempoTag = finalBpm > 116 ? 'fast' : (finalBpm < 88 ? 'slow' : 'medium');
    }

    const duetBoost = splitArtists(track?.artist || '').length >= 2;
    let inferredMood = mood || vibeCategory;
    if (!inferredMood || inferredMood === 'melodic') {
      if (instrumentalness >= 0.45 && finalEnergy >= 0.7) inferredMood = 'mass';
      else if (prior?.energy >= 0.75 && finalBpm >= 120) inferredMood = 'dance';
      else if (finalValence < 0.42 && finalAcoustic >= 0.42) inferredMood = 'sad';
      else if (duetBoost && finalAcoustic >= 0.35) inferredMood = 'romantic';
      else if (finalEnergy < 0.52) inferredMood = 'chill';
      else inferredMood = 'melodic';
    }

    let inferredGenre = genre || vibeCategory;
    if (!inferredGenre || inferredGenre === 'pop' || inferredGenre === 'melodic') {
      if (speechiness >= 0.2) inferredGenre = 'hiphop';
      else if (instrumentalness >= 0.45) inferredGenre = 'soundtrack-bgm';
      else if (finalEnergy >= 0.74 && finalDance >= 0.72) inferredGenre = 'kuthu-dance';
      else if (finalAcoustic >= 0.52) inferredGenre = 'acoustic-melody';
      else inferredGenre = duetBoost ? 'duet-melody' : 'pop-melody';
    }

    return {
      bpm: finalBpm,
      energy: finalEnergy,
      valence: finalValence,
      danceability: finalDance,
      acousticness: finalAcoustic,
      instrumentalness,
      liveness,
      loudness,
      speechiness,
      key,
      mode,
      duration: durSec,
      mood: inferredMood,
      vibeCategory: vibeCategory || inferredMood,
      genre: inferredGenre,
      tempoTag,
      language: extractLanguage(track)
    };
  }

  /**
   * Returns the 12-element continuous feature row mirroring Working_Notebook.ipynb:
   * [acousticness, danceability, duration_ms, energy, instrumentalness, key,
   *  liveness, loudness, mode, speechiness, tempo, valence]
   */
  function extractAcousticFeatures12(track, precomputedAc = null) {
    const ac = precomputedAc || extractAcousticsAndMood(track);
    return [
      ac.acousticness,
      ac.danceability,
      ac.duration * 1000,
      ac.energy,
      ac.instrumentalness,
      ac.key,
      ac.liveness,
      ac.loudness,
      ac.mode,
      ac.speechiness,
      ac.bpm,
      ac.valence
    ];
  }

  // -------------------- StandardScaler + Symmetric Jacobi PCA (8 components) --------------------

  /**
   * Eigen-decomposition of a symmetric d x d matrix via Jacobi rotations.
   * Exact and fast (<0.3ms for 12x12 covariance matrices).
   */
  function jacobiEigenSymmetric(matrix, maxSweeps = 50) {
    const n = matrix.length;
    const A = matrix.map(row => row.slice());
    const V = Array.from({ length: n }, (_, i) => {
      const row = new Array(n).fill(0);
      row[i] = 1;
      return row;
    });

    for (let sweep = 0; sweep < maxSweeps; sweep++) {
      let maxOff = 0;
      let p = 0;
      let q = 1;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const val = Math.abs(A[i][j]);
          if (val > maxOff) {
            maxOff = val;
            p = i;
            q = j;
          }
        }
      }
      if (maxOff < 1e-8) break;

      const app = A[p][p];
      const aqq = A[q][q];
      const apq = A[p][q];
      const tau = (aqq - app) / (2 * apq);
      const t = tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau));
      const c = 1 / Math.sqrt(1 + t * t);
      const s = t * c;

      A[p][p] = app - t * apq;
      A[q][q] = aqq + t * apq;
      A[p][q] = 0;
      A[q][p] = 0;

      for (let r = 0; r < n; r++) {
        if (r === p || r === q) continue;
        const arp = A[r][p];
        const arq = A[r][q];
        A[r][p] = c * arp - s * arq;
        A[p][r] = A[r][p];
        A[r][q] = s * arp + c * arq;
        A[q][r] = A[r][q];
      }

      for (let r = 0; r < n; r++) {
        const vrp = V[r][p];
        const vrq = V[r][q];
        V[r][p] = c * vrp - s * vrq;
        V[r][q] = s * vrp + c * vrq;
      }
    }

    const pairs = [];
    for (let i = 0; i < n; i++) {
      const eigVal = Math.max(0, A[i][i]);
      const vec = new Array(n);
      for (let r = 0; r < n; r++) vec[r] = V[r][i];
      pairs.push({ eigenvalue: eigVal, eigenvector: vec });
    }
    pairs.sort((a, b) => b.eigenvalue - a.eigenvalue);
    return pairs;
  }

  /**
   * Fits StandardScaler + PCA(n_components=8) across raw feature rows (Working_Notebook.ipynb).
   */
  function fitStandardScalerAndPCA(rows, nComponents = CONFIG.pcaComponents) {
    const N = rows.length;
    const D = N > 0 ? rows[0].length : 12;
    const means = new Array(D).fill(0);
    const stds = new Array(D).fill(1);

    if (N === 0) {
      return {
        means,
        stds,
        components: [],
        eigenvalues: [],
        explainedVarianceRatio: 0,
        project: (row) => row.slice(0, Math.min(nComponents, row.length))
      };
    }

    for (let i = 0; i < N; i++) {
      for (let j = 0; j < D; j++) means[j] += rows[i][j];
    }
    for (let j = 0; j < D; j++) means[j] /= N;

    for (let i = 0; i < N; i++) {
      for (let j = 0; j < D; j++) {
        const diff = rows[i][j] - means[j];
        stds[j] += diff * diff;
      }
    }
    for (let j = 0; j < D; j++) {
      const variance = (stds[j] - 1) / Math.max(1, N);
      stds[j] = variance > 1e-8 ? Math.sqrt(variance) : 1;
    }

    // Weight domain-salient columns subtly during standardization before PCA so key/mode don't drown energy/tempo
    const colPriority = [1.15, 1.15, 0.45, 1.30, 0.85, 0.35, 0.55, 0.90, 0.40, 0.65, 1.25, 1.15];
    const Z = rows.map(row => row.map((v, j) => ((v - means[j]) / stds[j]) * (colPriority[j] || 1)));

    // Small corpus fast path (N < 3): project using diagonal standardized axes directly
    if (N < 3) {
      return {
        means,
        stds,
        components: [],
        eigenvalues: [],
        explainedVarianceRatio: 1,
        project: (row) => {
          const z = row.map((v, j) => ((v - means[j]) / stds[j]) * (colPriority[j] || 1));
          return z.slice(0, Math.min(nComponents, D));
        }
      };
    }

    // Compute D x D sample covariance matrix (D = 12)
    const cov = Array.from({ length: D }, () => new Array(D).fill(0));
    const denom = Math.max(1, N - 1);
    for (let i = 0; i < N; i++) {
      const zi = Z[i];
      for (let a = 0; a < D; a++) {
        const za = zi[a];
        if (za === 0) continue;
        for (let b = a; b < D; b++) {
          cov[a][b] += za * zi[b];
        }
      }
    }
    for (let a = 0; a < D; a++) {
      for (let b = a; b < D; b++) {
        cov[a][b] /= denom;
        cov[b][a] = cov[a][b];
      }
    }

    const eigenPairs = jacobiEigenSymmetric(cov);
    const totalVar = eigenPairs.reduce((acc, p) => acc + p.eigenvalue, 0) || 1;
    const k = Math.min(Math.max(1, nComponents), D);
    const selected = eigenPairs.slice(0, k);
    const explainedVarianceRatio = selected.reduce((acc, p) => acc + p.eigenvalue, 0) / totalVar;

    function project(row) {
      const z = row.map((v, j) => ((v - means[j]) / stds[j]) * (colPriority[j] || 1));
      const out = new Array(k);
      for (let c = 0; c < k; c++) {
        const eigVec = selected[c].eigenvector;
        let dot = 0;
        for (let j = 0; j < D; j++) dot += z[j] * eigVec[j];
        out[c] = dot;
      }
      return out;
    }

    return {
      means,
      stds,
      components: selected.map(p => p.eigenvector),
      eigenvalues: selected.map(p => p.eigenvalue),
      explainedVarianceRatio,
      project
    };
  }

  // -------------------- Sublinear N-Gram (1..6) TF-IDF & Token Extraction --------------------

  /**
   * Generates word (1..2) + character n-grams (min..max within 1..6) mimicking
   * TfidfVectorizer(sublinear_tf=True, ngram_range=(1,6), max_features=10000).
   */
  function extractNGrams(text, minN = CONFIG.ngramMin, maxN = CONFIG.ngramMax) {
    const clean = cleanDisplayText(text);
    const counts = new Map();
    if (!clean) return counts;

    const words = clean.split(' ').filter(w => w.length >= 2);
    // Word unigrams & bigrams
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      counts.set(`w:${w}`, (counts.get(`w:${w}`) || 0) + 1);
      if (i + 1 < words.length) {
        const bg = `${w}_${words[i + 1]}`;
        counts.set(`bg:${bg}`, (counts.get(`bg:${bg}`) || 0) + 1);
      }
    }

    // Character n-grams (3..6) bounded cleanly on compact string
    const compact = clean.slice(0, 48);
    const lo = Math.max(1, minN);
    const hi = Math.min(6, Math.max(lo, maxN));
    for (let n = lo; n <= hi; n++) {
      if (compact.length < n) break;
      for (let i = 0; i <= compact.length - n; i++) {
        const slice = compact.slice(i, i + n);
        if (slice.trim().length < 2) continue;
        counts.set(`ng:${slice}`, (counts.get(`ng:${slice}`) || 0) + 1);
      }
    }
    return counts;
  }

  function extractTrackTokens(track) {
    if (!track) {
      return {
        vibeTokens: new Map(),
        nameNgramTokens: new Map(),
        metaTokens: new Map(),
        rawTags: [],
        ac: extractAcousticsAndMood(null),
        acoustic12: new Array(12).fill(0),
        popularity: 50,
        year: 0,
        duration: 210
      };
    }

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

    // High-weight vibe & taste tokens (mood, genre, language, tempo)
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

    const artists = splitArtists(track.artist || track.primaryArtist || '');
    artists.slice(0, 3).forEach((art, idx) => {
      addToken(vibeTokens, `artist:${art}`, idx === 0 ? fw.artist : fw.artist * 0.6);
    });

    const albumClean = String(track.album || '').toLowerCase().replace(/\(.*?\)/g, '').trim();
    if (albumClean && albumClean.length >= 3 && !/^(single|studio single|unknown|best of|hits)$/.test(albumClean)) {
      addToken(vibeTokens, `album:${albumClean}`, fw.album);
    }

    // X_names_sparse: Sublinear word + character n-gram (1..6) TF over title + album + artist
    const nameText = `${track.title || ''} ${albumClean}`.trim();
    const rawNgrams = extractNGrams(nameText);
    const nameNgramTokens = new Map();
    for (const [ng, rawCount] of rawNgrams.entries()) {
      // Sublinear TF: 1 + ln(tf) matching TfidfVectorizer(sublinear_tf=True)
      const subTf = (1 + Math.log(rawCount)) * (fw.titleNgram || 1.0);
      nameNgramTokens.set(ng, subTf);
    }

    // Single-value metadata buckets weighted substantially lower than vibe attributes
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

    const duration = ac.duration;
    const durBucket30 = Math.floor(duration / 30) * 30;
    addToken(metaTokens, `dur30:${durBucket30}`, fw.durationBucket);

    const acoustic12 = extractAcousticFeatures12(track, ac);

    return {
      vibeTokens,
      nameNgramTokens,
      metaTokens,
      rawTags,
      ac,
      acoustic12,
      popularity,
      year,
      duration
    };
  }

  function trackCacheKey(track) {
    if (!track) return '';
    return String(track.id || `${track.title || ''}::${track.artist || ''}`);
  }

  function applySublinearIdfMap(tfMap, idfFn, useSublinear = false) {
    const out = new Map();
    for (const [term, tf] of tfMap.entries()) {
      if (tf <= 0) continue;
      const scaledTf = useSublinear ? (1 + Math.log(tf)) : tf;
      out.set(term, scaledTf * idfFn(term));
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
    if (!arrA || !arrB || arrA.length === 0 || arrB.length === 0) return 0;
    const len = Math.min(arrA.length, arrB.length);
    let dot = 0;
    for (let i = 0; i < len; i++) dot += arrA[i] * arrB[i];
    return Math.min(1, Math.max(-1, dot));
  }

  /**
   * Pairwise Euclidean distance (Content_Based_Demo.ipynb pairwise_distances(..., metric='euclidean')).
   */
  function euclideanDistance(arrA, arrB) {
    if (!arrA || !arrB || arrA.length === 0 || arrB.length === 0) return 0;
    const len = Math.min(arrA.length, arrB.length);
    let sumSq = 0;
    for (let i = 0; i < len; i++) {
      const diff = arrA[i] - arrB[i];
      sumSq += diff * diff;
    }
    return Math.sqrt(sumSq);
  }

  /**
   * Converts Euclidean distance in standardized PCA space into [0, 1] RBF similarity.
   */
  function euclideanRbfSimilarity(arrA, arrB) {
    if (!arrA || !arrB || arrA.length === 0 || arrB.length === 0) return 0.5;
    const d = euclideanDistance(arrA, arrB);
    const dim = Math.max(1, Math.min(arrA.length, arrB.length));
    // Scaled variance so 0 dist => 1.0, moderate diff (~2) => ~0.60, large diff (~5) => ~0.05
    return Math.exp(-(d * d) / (2 * Math.max(3.5, dim * 0.65)));
  }

  /**
   * Builds the full UC-Spotify hybrid vector index across a corpus:
   * - Fits StandardScaler + 8-component PCA on 12 acoustic features
   * - Builds Sublinear N-Gram TF-IDF (max_features capped at 10000) & Vibe/Meta TF-IDF
   * - Exposes vectorize(track) returning { pcaVec, pcaRawVec, vibeVec, namesNgramVec, metaVec, audioVec, tokens }
   */
  function buildTfIdfIndex(tracks = []) {
    const valid = (Array.isArray(tracks) ? tracks : []).filter(Boolean);
    if (valid.length > 0) {
      lastCatalogSize = Math.max(lastCatalogSize, valid.length);
    }
    const N = Math.max(1, valid.length);
    const dfVibe = new Map();
    const dfNames = new Map();
    const dfMeta = new Map();

    const parsedCache = new Map();
    const acousticRows = [];

    for (const t of valid) {
      const tokens = extractTrackTokens(t);
      const tid = trackCacheKey(t);
      if (tid) parsedCache.set(tid, tokens);
      acousticRows.push(tokens.acoustic12);

      for (const term of tokens.vibeTokens.keys()) {
        dfVibe.set(term, (dfVibe.get(term) || 0) + 1);
      }
      for (const term of tokens.nameNgramTokens.keys()) {
        dfNames.set(term, (dfNames.get(term) || 0) + 1);
      }
      for (const term of tokens.metaTokens.keys()) {
        dfMeta.set(term, (dfMeta.get(term) || 0) + 1);
      }
    }

    // Cap N-gram vocabulary to top 10,000 features if huge catalog (matches max_features=10000)
    let allowedNamesSet = null;
    if (dfNames.size > 10000) {
      const topTerms = Array.from(dfNames.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10000)
        .map(e => e[0]);
      allowedNamesSet = new Set(topTerms);
    }

    const pcaModel = fitStandardScalerAndPCA(acousticRows, CONFIG.pcaComponents);
    lastPcaComponents = pcaModel.components.length || Math.min(CONFIG.pcaComponents, 12);
    lastTfidfVocabSize = (allowedNamesSet ? allowedNamesSet.size : dfNames.size) + dfVibe.size + dfMeta.size;

    const idfVibe = (term) => Math.log((1 + N) / (1 + (dfVibe.get(term) || 0))) + 1;
    const idfNames = (term) => {
      if (allowedNamesSet && !allowedNamesSet.has(term)) return 0;
      return Math.log((1 + N) / (1 + (dfNames.get(term) || 0))) + 1;
    };
    const idfMeta = (term) => Math.log((1 + N) / (1 + (dfMeta.get(term) || 0))) + 1;

    function vectorize(track) {
      const tid = trackCacheKey(track);
      const tokens = (tid && parsedCache.get(tid)) || extractTrackTokens(track);

      const vibeVec = normalizeSparseVector(applySublinearIdfMap(tokens.vibeTokens, idfVibe, true));
      const namesNgramVec = normalizeSparseVector(applySublinearIdfMap(tokens.nameNgramTokens, idfNames, false));
      const metaVec = normalizeSparseVector(applySublinearIdfMap(tokens.metaTokens, idfMeta, true));

      const pcaRawVec = pcaModel.project(tokens.acoustic12);
      const pcaVec = normalizeDenseVector(pcaRawVec);

      return {
        vibeVec,
        namesNgramVec,
        metaVec,
        pcaRawVec,
        pcaVec,
        audioVec: pcaVec, // Backwards-compatible alias for continuous acoustic subspace
        tokens
      };
    }

    return {
      N,
      vectorize,
      idfVibe,
      idfNames,
      idfMeta,
      pcaInfo: {
        components: pcaModel.components.length || Math.min(CONFIG.pcaComponents, 12),
        explainedVarianceRatio: pcaModel.explainedVarianceRatio,
        means: pcaModel.means,
        stds: pcaModel.stds
      }
    };
  }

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
    const namesAcc = new Map();
    const metaAcc = new Map();
    const pcaLen = primaryVec ? primaryVec.pcaVec.length : Math.min(CONFIG.pcaComponents, 12);
    const pcaNormAcc = new Array(pcaLen).fill(0);
    const pcaRawAcc = new Array(pcaLen).fill(0);

    const addWeighted = (vec, w) => {
      if (!vec || w <= 0) return;
      for (const [k, v] of vec.vibeVec.entries()) vibeAcc.set(k, (vibeAcc.get(k) || 0) + v * w);
      for (const [k, v] of vec.namesNgramVec.entries()) namesAcc.set(k, (namesAcc.get(k) || 0) + v * w);
      for (const [k, v] of vec.metaVec.entries()) metaAcc.set(k, (metaAcc.get(k) || 0) + v * w);
      for (let i = 0; i < pcaLen; i++) {
        pcaNormAcc[i] += (vec.pcaVec[i] || 0) * w;
        pcaRawAcc[i] += (vec.pcaRawVec[i] || 0) * w;
      }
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

    const normalizedPca = normalizeDenseVector(pcaNormAcc);
    return {
      vibeVec: normalizeSparseVector(vibeAcc),
      namesNgramVec: normalizeSparseVector(namesAcc),
      metaVec: normalizeSparseVector(metaAcc),
      pcaRawVec: pcaRawAcc,
      pcaVec: normalizedPca,
      audioVec: normalizedPca,
      tokens: primaryVec ? primaryVec.tokens : index.vectorize(extras[0]).tokens
    };
  }

  // -------------------- KNN + Decision-Tree Session Rating Ensemble --------------------

  function buildRatedTrainingSet(seedTrack, index) {
    const samples = [];
    const seen = new Set();

    // 1. Persisted trackRatings (1..10)
    const entries = Object.values(state.trackRatings || {});
    for (const item of entries) {
      if (!item || !item.track || !Number.isFinite(Number(item.rating))) continue;
      const tid = trackCacheKey(item.track);
      if (!tid || seen.has(tid)) continue;
      seen.add(tid);
      samples.push({
        id: tid,
        rating: Math.max(1, Math.min(10, Number(item.rating))),
        vec: index.vectorize(item.track),
        track: item.track
      });
    }

    // 2. Fallback/augment with positiveSeeds (rating 9) if not already in trackRatings
    for (const s of (state.positiveSeeds || [])) {
      if (!s) continue;
      const tid = trackCacheKey(s);
      if (!tid || seen.has(tid)) continue;
      seen.add(tid);
      samples.push({
        id: tid,
        rating: 9,
        vec: index.vectorize(s),
        track: s
      });
    }

    // 3. Active seed track itself serves as rating 9.5 exemplar so KNN centers around user's active choice
    if (seedTrack) {
      const sid = trackCacheKey(seedTrack);
      if (sid && !seen.has(sid)) {
        seen.add(sid);
        samples.push({
          id: sid,
          rating: 9.5,
          vec: index.vectorize(seedTrack),
          track: seedTrack
        });
      }
    }

    return samples;
  }

  /**
   * K-Nearest Neighbors Regressor/Classifier over stacked [X_pca, X_names_sparse] space.
   * Returns { predictedRating (1..10), normalizedScore (-1..1), neighborCount }.
   */
  function predictKnnRating(candVec, ratedSamples, k = CONFIG.knnNeighbors) {
    if (!candVec || !Array.isArray(ratedSamples) || ratedSamples.length === 0) {
      return { predictedRating: 6.5, normalizedScore: 0.15, neighborCount: 0 };
    }

    const neighbors = [];
    for (const sample of ratedSamples) {
      const sVec = sample.vec;
      const vibeC = cosineSimilaritySparse(candVec.vibeVec, sVec.vibeVec);
      const nameC = cosineSimilaritySparse(candVec.namesNgramVec, sVec.namesNgramVec);
      const pcaC = cosineSimilarityDense(candVec.pcaVec, sVec.pcaVec);
      const rbf = euclideanRbfSimilarity(candVec.pcaRawVec, sVec.pcaRawVec);
      const sim = Math.max(0.01, vibeC * 0.40 + pcaC * 0.25 + rbf * 0.20 + nameC * 0.15);
      neighbors.push({ rating: sample.rating, sim });
    }

    neighbors.sort((a, b) => b.sim - a.sim);
    const topN = neighbors.slice(0, Math.max(1, Math.min(k, neighbors.length)));

    const baselineNeutral = 5.5;
    const damping = 0.35;
    let deltaWeightedSum = 0;
    let simSum = 0;
    for (const n of topN) {
      const w = n.sim * n.sim;
      deltaWeightedSum += (n.rating - baselineNeutral) * w;
      simSum += w;
    }

    const predictedRating = Math.max(1, Math.min(10, baselineNeutral + (deltaWeightedSum / (simSum + damping))));
    const normalizedScore = Math.max(-1, Math.min(1, (predictedRating - baselineNeutral) / 4.5));
    return {
      predictedRating,
      normalizedScore,
      neighborCount: topN.length
    };
  }

  /**
   * Random-Forest / Decision-Tree Style Multi-Split Feature Scorer (Working_Notebook.ipynb).
   * Evaluates non-linear acoustic + metadata gates relative to seed & positive/negative exemplars.
   */
  function predictTreeEnsemble(seedTrack, candTrack, candVec, seedVec) {
    if (!seedTrack || !candVec || !seedVec) return 0;

    const sAc = seedVec.tokens.ac;
    const cAc = candVec.tokens.ac;

    // Tree 1: Language & Vocal/Instrumental Regime Split
    let tree1 = 0;
    if (sAc.language && cAc.language) {
      tree1 += sAc.language === cAc.language ? 0.55 : -0.65;
    }
    const instDiff = Math.abs(sAc.instrumentalness - cAc.instrumentalness);
    tree1 += instDiff <= 0.25 ? 0.35 : (instDiff >= 0.45 ? -0.45 : 0);

    // Tree 2: Energy & Tempo Quadrant Split
    let tree2 = 0;
    const eDiff = Math.abs(sAc.energy - cAc.energy);
    const bpmDiff = Math.abs(sAc.bpm - cAc.bpm);
    if (eDiff <= 0.16 && bpmDiff <= 18) tree2 = 0.85;
    else if (eDiff <= 0.28 && bpmDiff <= 28) tree2 = 0.35;
    else if (eDiff >= 0.42 || bpmDiff >= 45) tree2 = -0.65;

    // Tree 3: Valence (Emotional Tone) & Acoustic Warmth Split
    let tree3 = 0;
    const vDiff = Math.abs(sAc.valence - cAc.valence);
    const aDiff = Math.abs(sAc.acousticness - cAc.acousticness);
    if (vDiff <= 0.18 && aDiff <= 0.22) tree3 = 0.80;
    else if (vDiff >= 0.45 && aDiff >= 0.40) tree3 = -0.55;
    else tree3 = 0.15 - (vDiff + aDiff) * 0.4;

    // Tree 4: Song Form & Vibe Split (duet/duration compatibility)
    let tree4 = 0;
    const durRatio = Math.min(sAc.duration, cAc.duration) / Math.max(1, Math.max(sAc.duration, cAc.duration));
    tree4 += durRatio >= 0.65 ? 0.40 : (durRatio < 0.35 ? -0.45 : 0);
    if (sAc.mood && cAc.mood) {
      tree4 += sAc.mood === cAc.mood ? 0.50 : -0.15;
    }

    return Math.max(-1, Math.min(1, (tree1 + tree2 + tree3 + tree4) / 4));
  }

  // -------------------- History, Artist Cooldown & Local Feedback --------------------

  function recordPlayed(track) {
    if (!track || isPodcastTrack(track)) return state;
    const id = track.id !== undefined && track.id !== null ? String(track.id) : '';
    const title = String(track.title || '').trim();
    const key = id || normalizeTitleKey(title);
    if (!key) return state;

    state.recentlyPlayedIds = state.recentlyPlayedIds.filter(existing => existing !== key);
    state.recentlyPlayedIds.push(key);
    const maxHist = Math.max(4, Number(CONFIG.historySize) || 20);
    if (state.recentlyPlayedIds.length > maxHist) {
      state.recentlyPlayedIds = state.recentlyPlayedIds.slice(-maxHist);
    }

    const artistKey = getPrimaryArtistKey(track);
    if (artistKey) {
      state.recentArtists.unshift(artistKey);
      if (state.recentArtists.length > 8) {
        state.recentArtists = state.recentArtists.slice(0, 8);
      }
    }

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
      state.tagAffinity[tag] = Math.max(-1.5, Math.min(1.5, Number(next.toFixed(4))));
    }
  }

  function snapshotTrackForState(track) {
    return {
      id: track.id || trackCacheKey(track),
      title: track.title || '',
      artist: track.artist || '',
      album: track.album || '',
      language: extractLanguage(track),
      genre: track.genre || '',
      mood: track.mood || '',
      year: parseYear(track),
      duration: parseDuration(track),
      bpm: track.bpm,
      energy: track.energy,
      valence: track.valence,
      danceability: track.danceability,
      acousticness: track.acousticness
    };
  }

  function pushPositiveSeed(track) {
    if (!track || !track.title || isPodcastTrack(track)) return;
    const tid = String(track.id || track.title);
    state.positiveSeeds = (state.positiveSeeds || []).filter(s => String(s.id || s.title) !== tid);
    state.positiveSeeds.unshift(snapshotTrackForState(track));
    if (state.positiveSeeds.length > 10) {
      state.positiveSeeds = state.positiveSeeds.slice(0, 10);
    }
  }

  function setTrackRatingSnapshot(track, rating) {
    if (!track || !track.title || isPodcastTrack(track)) return;
    const tid = trackCacheKey(track);
    if (!tid) return;
    if (!state.trackRatings) state.trackRatings = {};
    state.trackRatings[tid] = {
      track: snapshotTrackForState(track),
      rating: Math.max(1, Math.min(10, Number(rating) || 6)),
      updatedAt: Date.now()
    };
  }

  /**
   * Records local playback feedback (like=10, >70% complete=9, engaged=7.5, <20s skip=2).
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
      rating: 6,
      updatedAt: Date.now()
    };

    if (resolvedEvent === 'like') {
      entry.boost = Math.min(1.2, entry.boost + 0.45);
      entry.skipPenalty = 0;
      entry.likes += 1;
      entry.rating = 10;
      adjustTagAffinity(track, 0.24);
      pushPositiveSeed(track);
      setTrackRatingSnapshot(track, 10);
    } else if (resolvedEvent === 'unlike') {
      entry.boost = Math.max(0, entry.boost - 0.35);
      entry.rating = Math.max(4, (entry.rating || 6) - 3);
      adjustTagAffinity(track, -0.10);
      setTrackRatingSnapshot(track, entry.rating);
    } else if (resolvedEvent === 'complete') {
      entry.boost = Math.min(1.0, entry.boost + 0.30);
      entry.skipPenalty = Math.max(0, entry.skipPenalty - 0.35);
      entry.completes += 1;
      entry.rating = Math.max(entry.rating || 6, 9);
      adjustTagAffinity(track, 0.16);
      pushPositiveSeed(track);
      setTrackRatingSnapshot(track, entry.rating);
    } else if (resolvedEvent === 'engaged') {
      entry.boost = Math.min(0.8, entry.boost + 0.12);
      entry.skipPenalty = Math.max(0, entry.skipPenalty - 0.15);
      entry.rating = Math.max(entry.rating || 6, 7.5);
      adjustTagAffinity(track, 0.06);
      setTrackRatingSnapshot(track, entry.rating);
    } else if (resolvedEvent === 'skip') {
      entry.skipPenalty = Math.min(1.5, entry.skipPenalty + 0.65);
      entry.boost = Math.max(0, entry.boost - 0.15);
      entry.skips += 1;
      entry.rating = 2;
      adjustTagAffinity(track, -0.18);
      setTrackRatingSnapshot(track, 2);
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
      const decay = Math.exp(-ageHours / 36);
      trackMod += (entry.boost || 0) * decay;
      trackMod -= (entry.skipPenalty || 0) * decay;
    }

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
    const ordered = [];
    const seen = new Set();

    const pushKey = (raw) => {
      if (!raw) return;
      const k = typeof raw === 'string' ? raw : (raw.id ? String(raw.id) : normalizeTitleKey(raw.title));
      if (!k) return;
      if (seen.has(k)) {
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

  function filterEligibleCandidates(candidates, options = {}) {
    const currentTrack = options.currentTrack || null;
    const externalHistory = options.history || [];
    const extraExcludeIds = options.excludeIds instanceof Set ? options.excludeIds : new Set(Array.isArray(options.excludeIds) ? options.excludeIds : []);
    const blockedArtists = Array.isArray(options.blockedArtists) ? options.blockedArtists.map(a => String(a).toLowerCase()) : [];
    const blockedTracks = new Set(Array.isArray(options.blockedTracks) ? options.blockedTracks.map(String) : []);
    const blockedTitles = new Set(Array.isArray(options.blockedTrackTitles) ? options.blockedTrackTitles.map(t => String(t).toLowerCase().trim()) : []);
    const currentId = currentTrack && currentTrack.id !== undefined ? String(currentTrack.id) : '';
    const currentTitle = currentTrack ? currentTrack.title : '';
    const nonSongRe = /\b(karaoke|instrumental|minus\s*one|party\s*tyme|prosource|ameritz|serene\s*songs|made\s*famous\s*by|in\s*the\s*style\s*of|type\s*beat|soundalike|backing\s*version|slowed|reverb|8d\s*audio|sped\s*up|nightcore|lullaby\s*version)\b/i;
    const allowDerivativeForSeed = currentTrack && nonSongRe.test(`${currentTrack.title || ''} ${currentTrack.artist || ''}`);
    const targetLanguage = options.targetLanguage
      ? String(options.targetLanguage).toLowerCase().trim()
      : (currentTrack ? extractLanguage(currentTrack) : '');

    const basePool = [];
    const seenBase = new Set();
    const seenCanonBase = new Set();
    for (const cand of (candidates || [])) {
      if (!cand || isPodcastTrack(cand)) continue;
      if (!allowDerivativeForSeed && nonSongRe.test(`${cand.title || ''} ${cand.artist || ''} ${cand.album || ''}`)) continue;
      const cid = cand.id !== undefined && cand.id !== null ? String(cand.id) : normalizeTitleKey(cand.title);
      const canonTitle = normalizeTitleKey(cand.title);
      const lowTitle = String(cand.title || '').toLowerCase().trim();
      if (!cid || seenBase.has(cid)) continue;
      if (canonTitle && seenCanonBase.has(canonTitle)) continue;
      if (basePool.some(prev => isSameSongOrReprise(cand.title, prev.title))) continue;
      if (currentId && cid === currentId) continue;
      if (currentTitle && isSameSongOrReprise(cand.title, currentTitle)) continue;
      if (extraExcludeIds.has(cid) || blockedTracks.has(cid) || (lowTitle && blockedTitles.has(lowTitle))) continue;
      if (blockedArtists.length > 0) {
        const artLow = String(cand.artist || '').toLowerCase();
        if (blockedArtists.some(ba => ba && artLow.includes(ba))) continue;
      }
      if (cand.duration && cand.duration <= 30) continue;
      seenBase.add(cid);
      if (canonTitle) seenCanonBase.add(canonTitle);
      basePool.push(cand);
    }

    if (basePool.length === 0) {
      return { eligible: [], evictedCount: 0, remainingHistory: state.recentlyPlayedIds.slice() };
    }

    // Build ID -> canonical title lookup tied to un-evicted history entries so eviction releases both ID & canonical title
    const histIdToMeta = new Map();
    const extraTitleHistory = [];
    (Array.isArray(state.recentMeta) ? state.recentMeta : []).forEach(m => {
      if (m && m.id && m.canonTitle) {
        histIdToMeta.set(String(m.id), { canon: m.canonTitle, rawTitle: m.canonTitle });
      }
    });
    (Array.isArray(externalHistory) ? externalHistory : []).forEach(h => {
      if (h && typeof h === 'object') {
        const hid = h.id !== undefined && h.id !== null ? String(h.id) : '';
        const hTitle = String(h.title || '').trim();
        const hCanon = normalizeTitleKey(hTitle);
        if (hid && (hCanon || hTitle)) {
          histIdToMeta.set(hid, { canon: hCanon, rawTitle: hTitle });
        } else if (hTitle) {
          extraTitleHistory.push({ canon: hCanon, rawTitle: hTitle });
        }
      }
    });

    let workingHistory = buildRecentHistoryOrder(externalHistory);
    let evictedCount = 0;

    const filterByHistory = (histList, enforceLanguage = true) => {
      const histSet = new Set(histList);
      const histCanonSet = new Set();
      const histRawTitles = [];
      for (const hid of histList) {
        const m = histIdToMeta.get(hid);
        if (m) {
          if (m.canon) histCanonSet.add(m.canon);
          if (m.rawTitle) histRawTitles.push(m.rawTitle);
        }
      }
      for (const em of extraTitleHistory) {
        if (em.canon) histCanonSet.add(em.canon);
        if (em.rawTitle) histRawTitles.push(em.rawTitle);
      }
      return basePool.filter(cand => {
        const cid = cand.id !== undefined && cand.id !== null ? String(cand.id) : normalizeTitleKey(cand.title);
        if (histSet.has(cid)) return false;
        const cCanon = normalizeTitleKey(cand.title);
        if (cCanon && histCanonSet.has(cCanon)) return false;
        if (cand.title && histRawTitles.some(ht => isSameSongOrReprise(cand.title, ht))) return false;
        if (enforceLanguage && targetLanguage && targetLanguage !== 'unknown') {
          const cLang = extractLanguage(cand);
          if (!cLang || cLang !== targetLanguage) return false;
        }
        return true;
      });
    };

    const STRICT_REGIONAL_LANGUAGES = new Set(['tamil', 'telugu', 'hindi', 'malayalam', 'kannada', 'punjabi', 'marathi', 'bengali', 'gujarati']);
    const isRegionalTarget = Boolean(targetLanguage && STRICT_REGIONAL_LANGUAGES.has(targetLanguage));
    const hasLanguageMatchesInPool = Boolean(targetLanguage && targetLanguage !== 'unknown') && basePool.some(cand => {
      const cLang = extractLanguage(cand);
      return cLang === targetLanguage;
    });
    const mustEnforceLanguage = Boolean(targetLanguage && targetLanguage !== 'unknown' && (hasLanguageMatchesInPool || isRegionalTarget));

    let eligible = filterByHistory(workingHistory, true);

    if (eligible.length === 0 && targetLanguage && !mustEnforceLanguage) {
      eligible = filterByHistory(workingHistory, false);
    }

    while (eligible.length === 0 && workingHistory.length > 1) {
      const drop = Math.max(1, Math.ceil(workingHistory.length * CONFIG.evictFraction));
      workingHistory = workingHistory.slice(drop);
      evictedCount += drop;
      eligible = filterByHistory(workingHistory, Boolean(targetLanguage));
      if (eligible.length === 0 && targetLanguage && !mustEnforceLanguage) {
        eligible = filterByHistory(workingHistory, false);
      }
    }

    if (eligible.length === 0 && workingHistory.length === 1) {
      evictedCount += 1;
      workingHistory = [];
      eligible = mustEnforceLanguage
        ? basePool.filter(cand => extractLanguage(cand) === targetLanguage)
        : basePool;
    }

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

  // -------------------- Hybrid Scoring: Stacked PCA + N-Gram TF-IDF + KNN + Trees --------------------

  function scoreCandidates(seedTrack, candidates, options = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return [];

    const corpus = seedTrack ? [seedTrack, ...candidates] : [...candidates];
    if (Array.isArray(options.corpus)) {
      corpus.push(...options.corpus);
    }

    const index = buildTfIdfIndex(corpus);
    const seedComposite = buildCompositeSeedVector(seedTrack, index, state.positiveSeeds);
    const seedPrimary = seedTrack ? index.vectorize(seedTrack) : seedComposite;
    const ratedSamples = buildRatedTrainingSet(seedTrack, index);
    const recentArtists = buildRecentArtistsOrder(seedTrack, options.history || []);
    const recentSet = new Set(buildRecentHistoryOrder(options.history || []));
    const bw = CONFIG.blendWeights;

    const scored = candidates.map((cand) => {
      const candVec = index.vectorize(cand);
      const cid = String(cand.id || normalizeTitleKey(cand.title));

      // 1. Sublinear TF-IDF cosine similarity on vibe/taste attributes
      const compVibeSim = seedComposite ? cosineSimilaritySparse(seedComposite.vibeVec, candVec.vibeVec) : 0;
      const primVibeSim = seedPrimary ? cosineSimilaritySparse(seedPrimary.vibeVec, candVec.vibeVec) : compVibeSim;
      const vibeSim = primVibeSim * 0.65 + compVibeSim * 0.35;

      // 2. Sublinear N-Gram (1..6) title/artist/album TF-IDF cosine (Working_Notebook X_names_sparse)
      const namesNgramSim = seedPrimary
        ? cosineSimilaritySparse(seedPrimary.namesNgramVec, candVec.namesNgramVec)
        : (seedComposite ? cosineSimilaritySparse(seedComposite.namesNgramVec, candVec.namesNgramVec) : 0);

      // 3. PCA Orthogonal Acoustic Subspace Cosine + Pairwise Euclidean RBF Similarity
      const audioSim = seedComposite ? cosineSimilarityDense(seedComposite.pcaVec, candVec.pcaVec) : 0;
      const euclideanSim = seedPrimary
        ? euclideanRbfSimilarity(seedPrimary.pcaRawVec, candVec.pcaRawVec)
        : (seedComposite ? euclideanRbfSimilarity(seedComposite.pcaRawVec, candVec.pcaRawVec) : 0.5);

      // 4. Lower-weight single-value metadata bucket cosine
      const metaSim = seedComposite ? cosineSimilaritySparse(seedComposite.metaVec, candVec.metaVec) : 0;

      // 5. Session Ratings KNN + Decision-Tree Ensemble
      const knnRes = predictKnnRating(candVec, ratedSamples, CONFIG.knnNeighbors);
      const treeScore = predictTreeEnsemble(seedTrack, cand, candVec, seedPrimary || seedComposite);

      // 6. Vibe compatibility boundary check
      let vibeBoundaryPenalty = 0;
      const ve = global.VibeEngine;
      if (seedTrack && ve && typeof ve.detectVibeCategory === 'function' && typeof ve.isVibeCompatible === 'function') {
        const sVibe = ve.detectVibeCategory(seedTrack);
        const cVibe = ve.detectVibeCategory(cand);
        if (!ve.isVibeCompatible(sVibe, cVibe, true)) {
          vibeBoundaryPenalty = 0.42;
        }
      }

      // 7. Controlled Discovery & Feedback
      const playsInSession = state.playCounts[cid] || 0;
      const discoveryScore = recentSet.has(cid)
        ? 0.0
        : (playsInSession === 0 ? 1.0 : 1.0 / (1 + playsInSession));

      const feedbackScore = getFeedbackAdjustment(cand);
      const artistCooldownPenalty = options.disableArtistCooldown ? 0 : getArtistCooldownPenalty(cand, recentArtists);

      const totalScore =
        bw.vibeTfIdfCosine * vibeSim +
        bw.namesNgramCosine * namesNgramSim +
        bw.acousticCosine * audioSim +
        bw.euclideanRbf * euclideanSim +
        bw.knnRatingScore * knnRes.normalizedScore +
        bw.treeEnsemble * treeScore +
        bw.metaTfIdfCosine * metaSim +
        bw.userFeedback * feedbackScore +
        bw.discovery * discoveryScore -
        artistCooldownPenalty -
        vibeBoundaryPenalty;

      return {
        track: cand,
        score: totalScore,
        breakdown: {
          vibeSim,
          namesNgramSim,
          audioSim,
          euclideanSim,
          knnRating: knnRes.predictedRating,
          knnScore: knnRes.normalizedScore,
          treeScore,
          metaSim,
          feedbackScore,
          discoveryScore,
          artistCooldownPenalty,
          vibeBoundaryPenalty,
          pcaComponents: index.pcaInfo.components,
          pcaVariance: index.pcaInfo.explainedVarianceRatio
        }
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  /**
   * Weighted top 6-8 probabilistic selection (never blind index 0 unless deterministic=true).
   */
  function selectWeightedTopK(scoredCandidates, options = {}) {
    if (!Array.isArray(scoredCandidates) || scoredCandidates.length === 0) return null;
    if (scoredCandidates.length === 1) return scoredCandidates[0];

    const minK = Math.max(1, Number(options.topKMin ?? CONFIG.topKMin) || 6);
    const maxK = Math.max(minK, Number(options.topKMax ?? CONFIG.topKMax) || 8);
    const targetK = options.k || Math.min(scoredCandidates.length, Math.min(maxK, Math.max(minK, 7)));
    const pool = scoredCandidates.slice(0, Math.min(targetK, scoredCandidates.length));

    const temp = Math.max(0.03, Number(options.temperature ?? CONFIG.samplingTemperature) || 0.15);
    const maxScore = pool[0].score;
    const weights = pool.map((item, idx) => {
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
      blockedTrackTitles: options.blockedTrackTitles || taste?.blockedTrackTitles || [],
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
    const fitPct = Math.round(Math.min(99, Math.max(62, (bd.vibeSim * 0.45 + bd.audioSim * 0.25 + bd.euclideanSim * 0.30) * 100)));
    const ac = extractAcousticsAndMood(track);
    if (!track._vibeWhy) {
      if (bd.knnRating >= 8.2) {
        track._vibeWhy = `Spotify-Engine KNN match (rated ${bd.knnRating.toFixed(1)}/10 • ${fitPct}% fit)`;
      } else if (bd.vibeSim >= 0.45 || bd.euclideanSim >= 0.7) {
        track._vibeWhy = `${ac.mood ? ac.mood[0].toUpperCase() + ac.mood.slice(1) : 'PCA Acoustic'} vibe match (${fitPct}% fit)`;
      } else {
        track._vibeWhy = `PCA + N-gram discovery blend (${fitPct}% fit)`;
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

  function recommendQueue(seedTrack, candidates, count = 18, options = {}) {
    if (!Array.isArray(candidates) || candidates.length === 0) return [];
    const results = [];
    const rollingExclude = new Set(options.excludeIds instanceof Set ? options.excludeIds : []);
    if (seedTrack?.id) rollingExclude.add(String(seedTrack.id));
    const rollingArtists = buildRecentArtistsOrder(seedTrack, options.history || []);
    const rollingCanon = new Set();
    const rollingTitles = [];
    if (seedTrack?.title) {
      rollingTitles.push(seedTrack.title);
      const c = normalizeTitleKey(seedTrack.title);
      if (c) rollingCanon.add(c);
    }
    const artistCountMap = new Map();
    const albumCountMap = new Map();
    const cleanAlb = (alb) => String(alb || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/\b(original motion picture soundtrack|soundtrack|theme|single|ost|ep)\b/gi, '').trim();

    const taste = options.taste || (global.ProfileManager?.getUserTaste?.()) || null;
    const filterRes = filterEligibleCandidates(candidates, {
      currentTrack: seedTrack,
      history: options.history || (global.AudioPlayer?.history) || [],
      excludeIds: rollingExclude,
      blockedArtists: options.blockedArtists || taste?.blockedArtists || [],
      blockedTracks: options.blockedTracks || taste?.blockedTracks || [],
      blockedTrackTitles: options.blockedTrackTitles || taste?.blockedTrackTitles || [],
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
        if (cand.title && rollingTitles.some(rt => isSameSongOrReprise(cand.title, rt))) return false;
        return true;
      });
      if (remainingPool.length === 0) break;

      const diversePool = remainingPool.filter(cand => {
        const art = getPrimaryArtistKey(cand);
        if (art && (artistCountMap.get(art) || 0) >= 2) return false;
        const alb = cleanAlb(cand.album);
        if (alb && alb.length > 2 && !/\b(best of|hits|top|collection|evergreen|single)\b/i.test(alb)) {
          if ((albumCountMap.get(alb) || 0) >= 1) return false;
        }
        return true;
      });
      const stepPool = diversePool.length > 0 ? diversePool : remainingPool;

      const scored = scoreCandidates(activeAnchor, stepPool, {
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
      if (t.title) rollingTitles.push(t.title);
      const tCanon = normalizeTitleKey(t.title);
      if (tCanon) rollingCanon.add(tCanon);
      const tArt = getPrimaryArtistKey(t);
      if (tArt) {
        artistCountMap.set(tArt, (artistCountMap.get(tArt) || 0) + 1);
        rollingArtists.unshift(tArt);
        if (rollingArtists.length > 6) rollingArtists.pop();
      }
      const tAlb = cleanAlb(t.album);
      if (tAlb && tAlb.length > 2) albumCountMap.set(tAlb, (albumCountMap.get(tAlb) || 0) + 1);
      if (results.length % 3 === 0) activeAnchor = t;
    }

    return results;
  }

  function pickNextShuffledIndex(queue, currentIndex, history = []) {
    if (!Array.isArray(queue) || queue.length <= 1) return 0;
    const currentTrack = (currentIndex >= 0 && currentIndex < queue.length) ? queue[currentIndex] : null;
    const candidates = queue
      .map((t, idx) => ({ t, idx }))
      .filter(({ t, idx }) => idx !== currentIndex && t && !isPodcastTrack(t));

    if (candidates.length === 0) return (currentIndex + 1) % queue.length;

    const playedIds = new Set(Array.isArray(state.recentlyPlayedIds) ? state.recentlyPlayedIds.map(String) : []);
    const playedCanon = new Set((Array.isArray(state.recentMeta) ? state.recentMeta : []).map(m => m?.canonTitle).filter(Boolean));
    const playedTitles = [];
    (Array.isArray(history) ? history : []).forEach(h => {
      if (!h) return;
      if (typeof h === 'string') {
        playedIds.add(h);
      } else {
        if (h.id) playedIds.add(String(h.id));
        if (h.title) {
          playedTitles.push(h.title);
          const c = normalizeTitleKey(h.title);
          if (c) playedCanon.add(c);
        }
      }
    });
    if (currentTrack?.id) playedIds.add(String(currentTrack.id));
    if (currentTrack?.title) {
      playedTitles.push(currentTrack.title);
      const c = normalizeTitleKey(currentTrack.title);
      if (c) playedCanon.add(c);
    }

    const unplayedCandidates = candidates.filter(({ t }) => {
      const tid = String(t.id || '');
      if (tid && playedIds.has(tid)) return false;
      const c = normalizeTitleKey(t.title || '');
      if (c && playedCanon.has(c)) return false;
      if (t.title && playedTitles.some(pt => isSameSongOrReprise(t.title, pt))) return false;
      return true;
    });
    const effectiveCandidates = unplayedCandidates.length > 0 ? unplayedCandidates : candidates;

    const indexByTrack = new Map();
    effectiveCandidates.forEach(({ t, idx }) => {
      const k = String(t.id || `${t.title || ''}::${idx}`);
      if (!indexByTrack.has(k)) indexByTrack.set(k, idx);
    });

    const res = recommendNextTrack(
      currentTrack,
      effectiveCandidates.map(c => c.t),
      { history, mutateState: unplayedCandidates.length === 0, targetLanguage: '' }
    );
    if (res && res.track) {
      const k = String(res.track.id || `${res.track.title || ''}::${queue.indexOf(res.track)}`);
      if (indexByTrack.has(k)) return indexByTrack.get(k);
      const exactIdx = queue.indexOf(res.track);
      if (exactIdx >= 0 && exactIdx !== currentIndex) return exactIdx;
    }
    return effectiveCandidates[Math.floor(Math.random() * effectiveCandidates.length)].idx;
  }

  function clearHistory() {
    state = createEmptyState();
    saveState();
  }

  function syncStateToIndexedDB(overrideState = null) {
    return new Promise((resolve) => {
      try {
        if (overrideState && typeof overrideState === 'object') {
          state = { ...createEmptyState(), ...overrideState };
        }
        const key = getStorageKey();
        const serialized = JSON.stringify(state);
        if (typeof global.localStorage !== 'undefined') {
          global.localStorage.setItem(key, serialized);
        }
        if (typeof indexedDB === 'undefined') return resolve(false);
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
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
            tx.objectStore(IDB_STORE).put({ key, value: serialized, updatedAt: Date.now() });
          } catch (err) {
            resolve(false);
          }
        };
        req.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  }

  function getStats() {
    const fbEntries = Object.values(state.trackFeedback || {});
    const boostedTracks = fbEntries.filter(f => (f?.boost || 0) > 0 || (f?.likes || 0) > 0 || (f?.completes || 0) > 0).length;
    const penalizedTracks = fbEntries.filter(f => (f?.skipPenalty || 0) > 0 || (f?.skips || 0) > 0).length;
    const poolSize = (typeof global !== 'undefined' && Array.isArray(global.MasterSongCatalog) && global.MasterSongCatalog.length > 0)
      ? global.MasterSongCatalog.length
      : ((typeof global !== 'undefined' && Array.isArray(global.AllSongPool)) ? global.AllSongPool.length : 0);
    return {
      engine: 'Omonk Spotify-Recommendation-Engine (PCA + Sublinear N-Gram TF-IDF + KNN)',
      historySize: CONFIG.historySize,
      catalogSize: Math.max(lastCatalogSize, poolSize),
      pcaComponents: lastPcaComponents,
      tfidfVocabSize: lastTfidfVocabSize,
      recentlyPlayedCount: state.recentlyPlayedIds.length,
      recentlyPlayedIds: [...state.recentlyPlayedIds],
      recentArtists: [...state.recentArtists],
      positiveSeedsCount: (state.positiveSeeds || []).length,
      ratedTracksCount: Object.keys(state.trackRatings || {}).length,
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
    syncStateToIndexedDB,
    getStats,
    getRatingsMap: () => ({ ...(state.trackRatings || {}) }),
    getRecentlyPlayedIds: () => [...state.recentlyPlayedIds],
    getRecentArtists: () => [...state.recentArtists],
    getRecentMeta: () => [...(state.recentMeta || [])],
    recordPlayed,
    recordFeedback,
    extractTrackTokens,
    extractAcousticFeatures12,
    extractNGrams,
    fitStandardScalerAndPCA,
    buildTfIdfIndex,
    buildFeatureVector,
    cosineSimilaritySparse,
    cosineSimilarityDense,
    euclideanDistance,
    euclideanRbfSimilarity,
    predictKnnRating,
    predictTreeEnsemble,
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
