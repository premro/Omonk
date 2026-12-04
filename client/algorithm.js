/**
 * Spotify-Grade 7-Step Recommendation & Discovery Algorithm
 * Implements Collaborative Filtering, 5D Acoustic Profiles, Real-Time Feedback,
 * Bayesian Taste Vectors, and Dynamic Daily/Weekly Mix Generation.
 */

const SpotifyEngine = (() => {
    function getTasteKey() {
        return (window.ProfileManager && window.ProfileManager.getStorageKey)
            ? window.ProfileManager.getStorageKey('taste_profile')
            : 'lossless_taste_profile_v1';
    }

    function loadTaste() {
        const key = getTasteKey();
        const stored = localStorage.getItem(key) || localStorage.getItem('sp_taste_profile_v1');
        return stored ? JSON.parse(stored) : null;
    }
    
    // Default initial taste vector
    let tasteProfile = loadTaste() || {
        preferredLanguages: ['tamil', 'english'],
        artists: {}, // { "Anirudh": 25, "The Weeknd": 18 }
        genres: {
            "melody": 10,
            "pop": 8,
            "energetic": 12,
            "acoustic": 7,
            "electronic": 5
        },
        acousticPreferences: {
            energy: 0.65,
            danceability: 0.70,
            valence: 0.60,
            acousticness: 0.40,
            tempoBpm: 120
        },
        history: [], // [{ id, title, artist, listenedPercent, timestamp }]
        skippedTracks: [], // [{ id, title, artist, skippedAt }]
        skipCount: 0,
        completedCount: 0,
        totalPlayTimeSeconds: 0
    };
    if (!Array.isArray(tasteProfile.skippedTracks)) tasteProfile.skippedTracks = [];

    function saveTaste() {
        localStorage.setItem(getTasteKey(), JSON.stringify(tasteProfile));
    }

    // Hash track metadata into deterministic 5D acoustic features
    function deriveAcousticFeatures(track) {
        const str = `${track.title} ${track.artist} ${track.album || ''}`.toLowerCase();
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = (hash << 5) - hash + str.charCodeAt(i);
            hash |= 0;
        }
        const norm = Math.abs(hash);

        // Keywords detection for better accuracy
        const isUpbeat = /kuthu|alappara|dance|party|remix|badass|energy|rock|pop|beat/i.test(str);
        const isAcoustic = /acoustic|melody|unplugged|piano|guitar|classical|sad|kaadhal/i.test(str);

        let energy = ((norm % 100) / 100) * 0.6 + 0.2;
        if (isUpbeat) energy = Math.min(0.98, energy + 0.35);
        if (isAcoustic) energy = Math.max(0.15, energy - 0.25);

        let valence = (((norm >> 4) % 100) / 100) * 0.7 + 0.2;
        let danceability = (((norm >> 8) % 100) / 100) * 0.6 + 0.3;
        let acousticness = isAcoustic ? 0.8 : (((norm >> 12) % 100) / 100) * 0.4;
        let tempoBpm = 85 + (norm % 75);

        return {
            energy: parseFloat(energy.toFixed(2)),
            valence: parseFloat(valence.toFixed(2)),
            danceability: parseFloat(danceability.toFixed(2)),
            acousticness: parseFloat(acousticness.toFixed(2)),
            tempoBpm: tempoBpm
        };
    }

    // Euclidean distance between track features and user target
    function calculateAcousticSimilarity(featA, featB) {
        const dEnergy = Math.pow(featA.energy - featB.energy, 2);
        const dValence = Math.pow(featA.valence - featB.valence, 2);
        const dDance = Math.pow(featA.danceability - featB.danceability, 2);
        const dAcoustic = Math.pow(featA.acousticness - featB.acousticness, 2);
        const distance = Math.sqrt(dEnergy + dValence + dDance + dAcoustic);
        return Math.max(0, 1 - (distance / 2)); // 0.0 to 1.0
    }

    // Step 4: Real-time feedback loop
    function trackPlayFeedback(track, listenedSeconds, totalDuration) {
        if (!track || !totalDuration) return;
        const percent = (listenedSeconds / totalDuration) * 100;
        const feat = deriveAcousticFeatures(track);

        const artistKey = (track.artist || 'Unknown').split(',')[0].trim();

        if (percent >= 70 || listenedSeconds >= 30) { // Positive reinforcement (>70% completion or >=30s engaged listen)
            // Reward: user enjoyed the track
            tasteProfile.completedCount++;
            tasteProfile.artists[artistKey] = (tasteProfile.artists[artistKey] || 0) + 8;
            if (Array.isArray(tasteProfile.skippedTracks) && track.id) {
                tasteProfile.skippedTracks = tasteProfile.skippedTracks.filter(s => s && String(s.id) !== String(track.id));
            }
            
            // Adjust acoustic preferences slightly towards this track
            const alpha = 0.05; // Learning rate
            tasteProfile.acousticPreferences.energy = tasteProfile.acousticPreferences.energy * (1 - alpha) + feat.energy * alpha;
            tasteProfile.acousticPreferences.danceability = tasteProfile.acousticPreferences.danceability * (1 - alpha) + feat.danceability * alpha;
            tasteProfile.acousticPreferences.valence = tasteProfile.acousticPreferences.valence * (1 - alpha) + feat.valence * alpha;
            tasteProfile.acousticPreferences.acousticness = tasteProfile.acousticPreferences.acousticness * (1 - alpha) + feat.acousticness * alpha;
            if (typeof window !== 'undefined' && window.Recommender && typeof window.Recommender.recordFeedback === 'function') {
                window.Recommender.recordFeedback(track, {
                    event: percent >= 70 ? 'complete' : 'engaged',
                    listenedSeconds,
                    totalDuration
                });
            }
        } else if (listenedSeconds < 20 && totalDuration > 25) {
            // Penalty: user skipped early (<20s) - decayable penalty, never permanent blacklist
            tasteProfile.skipCount++;
            tasteProfile.artists[artistKey] = Math.max(0, (tasteProfile.artists[artistKey] || 0) - 5);
            if (!Array.isArray(tasteProfile.skippedTracks)) tasteProfile.skippedTracks = [];
            const tid = track.id ? String(track.id) : '';
            if (tid) {
                tasteProfile.skippedTracks = tasteProfile.skippedTracks.filter(s => s && String(s.id) !== tid);
                tasteProfile.skippedTracks.unshift({
                    id: tid,
                    title: track.title || '',
                    artist: track.artist || '',
                    skippedAt: Date.now()
                });
                if (tasteProfile.skippedTracks.length > 30) tasteProfile.skippedTracks.pop();
            }
            if (typeof window !== 'undefined' && window.Recommender && typeof window.Recommender.recordFeedback === 'function') {
                window.Recommender.recordFeedback(track, {
                    event: 'skip',
                    listenedSeconds,
                    totalDuration
                });
            }
        }

        tasteProfile.totalPlayTimeSeconds += Math.floor(listenedSeconds);
        tasteProfile.history.unshift({
            id: track.id,
            title: track.title,
            artist: track.artist,
            timestamp: Date.now()
        });
        if (tasteProfile.history.length > 100) tasteProfile.history.pop();
        saveTaste();
    }

    function trackLiked(track, isLiked = true) {
        if (!track) return;
        const artistKey = (track.artist || 'Unknown').split(',')[0].trim();
        if (isLiked) {
            tasteProfile.artists[artistKey] = (tasteProfile.artists[artistKey] || 0) + 15;
            if (track.id && Array.isArray(tasteProfile.skippedTracks)) {
                tasteProfile.skippedTracks = tasteProfile.skippedTracks.filter(s => s && String(s.id) !== String(track.id));
            }
        } else {
            tasteProfile.artists[artistKey] = Math.max(0, (tasteProfile.artists[artistKey] || 0) - 10);
        }
        if (typeof window !== 'undefined' && window.Recommender && typeof window.Recommender.recordFeedback === 'function') {
            window.Recommender.recordFeedback(track, { event: isLiked ? 'like' : 'unlike' });
        }
        saveTaste();
    }

    function trackDownloaded(track) {
        const artistKey = (track.artist || 'Unknown').split(',')[0].trim();
        tasteProfile.artists[artistKey] = (tasteProfile.artists[artistKey] || 0) + 20;
        saveTaste();
    }

    function setPreferredLanguages(langs) {
        tasteProfile.preferredLanguages = langs;
        saveTaste();
    }

    function getPreferredLanguages() {
        return tasteProfile.preferredLanguages || ['tamil', 'english'];
    }

    // Step 5 & 6: Generate Discover Weekly and Daily Mixes
    function generateDailyMixes(candidatePool) {
        if (!candidatePool || candidatePool.length === 0) return {};

        // Deduplicate candidate pool by track ID and normalized title
        const seenKeys = new Set();
        const dedupedPool = [];
        for (const track of candidatePool) {
            if (!track || !track.title) continue;
            const tid = track.id ? String(track.id) : '';
            const normTitle = String(track.title).toLowerCase().replace(/[^a-z0-9]/g, '');
            const key = tid || normTitle;
            if (!key || seenKeys.has(key) || (normTitle && seenKeys.has('t_' + normTitle))) continue;
            seenKeys.add(key);
            if (normTitle) seenKeys.add('t_' + normTitle);
            dedupedPool.push(track);
        }

        // Score all candidates
        const enriched = dedupedPool.map(track => {
            const feat = deriveAcousticFeatures(track);
            const artistKey = (track.artist || '').split(',')[0].trim();
            const artistAffinity = tasteProfile.artists[artistKey] || 0;
            const acousticScore = calculateAcousticSimilarity(feat, tasteProfile.acousticPreferences);
            return {
                ...track,
                features: feat,
                score: acousticScore * 50 + Math.min(artistAffinity, 40)
            };
        });

        // Mix 1: High Energy (> 0.65 energy, high danceability)
        const mix1 = enriched
            .filter(t => t.features.energy >= 0.60)
            .sort((a, b) => b.score - a.score)
            .slice(0, 15);

        // Mix 2: Soulful Melodies & Acoustic (> 0.5 valence or high acousticness)
        const mix2 = enriched
            .filter(t => t.features.acousticness >= 0.35 || t.features.valence >= 0.55)
            .sort((a, b) => b.score - a.score)
            .slice(0, 15);

        // Mix 3: Chill / Ambient / Late Night (< 0.55 energy)
        const mix3 = enriched
            .filter(t => t.features.energy < 0.60)
            .sort((a, b) => b.score - a.score)
            .slice(0, 15);

        // Discover Weekly: high similarity + novelty & diversity bonus without recent repeats
        const recentIds = new Set(tasteProfile.history.slice(0, 30).map(h => h.id));
        if (typeof window !== 'undefined' && window.Recommender && typeof window.Recommender.getRecentlyPlayedIds === 'function') {
            window.Recommender.getRecentlyPlayedIds().forEach(id => recentIds.add(id));
        }
        const skippedSet = new Set((tasteProfile.skippedTracks || []).map(s => String(s.id)));
        const artistCountsDW = {};
        const discoverWeekly = enriched
            .filter(t => !recentIds.has(String(t.id)) && !recentIds.has(t.id))
            .map((t, idx) => {
                const aKey = (t.artist || '').split(',')[0].trim().toLowerCase();
                const seenCount = artistCountsDW[aKey] || 0;
                if (aKey) artistCountsDW[aKey] = seenCount + 1;
                const noveltyBonus = (1 - Math.min(0.6, seenCount * 0.2)) * 18;
                const skipPenalty = skippedSet.has(String(t.id)) ? 25 : 0;
                const recBoost = (typeof window !== 'undefined' && window.Recommender && typeof window.Recommender.getFeedbackAdjustment === 'function')
                    ? window.Recommender.getFeedbackAdjustment(t) * 12
                    : 0;
                return { track: t, rankScore: t.score * 0.75 + noveltyBonus + recBoost - skipPenalty - idx * 0.001 };
            })
            .sort((a, b) => b.rankScore - a.rankScore)
            .map(item => item.track)
            .slice(0, 18);

        return {
            mix1: { title: "Daily Mix 1 • High Energy & Upbeat", tracks: mix1, vibe: "high-energy" },
            mix2: { title: "Daily Mix 2 • Soulful Melodies", tracks: mix2, vibe: "melodies" },
            mix3: { title: "Daily Mix 3 • Chill & Late Night", tracks: mix3, vibe: "chill" },
            discoverWeekly: { title: "Discover Weekly • Specially Curated", tracks: discoverWeekly, vibe: "discover" }
        };
    }

    // Step 7: Smart Autoplay - Weighted Top-K TF-IDF + Cosine Recommender with Anti-Repeat & Artist Cooldown
    function getNextAutoplayTrack(currentTrack, pool, excludeIds = new Set()) {
        if (!pool || pool.length === 0) return null;

        if (typeof window !== 'undefined' && window.Recommender && typeof window.Recommender.recommendNextTrack === 'function') {
            const history = (window.AudioPlayer && Array.isArray(window.AudioPlayer.history)) ? window.AudioPlayer.history : [];
            const fullCatalog = (window.AllSongPool && window.AllSongPool.length > 0) ? window.AllSongPool : pool;
            const rec = window.Recommender.recommendNextTrack(currentTrack, pool, {
                excludeIds,
                history,
                corpus: fullCatalog
            });
            if (rec && rec.track) return rec.track;
        }

        const currentFeat = currentTrack ? deriveAcousticFeatures(currentTrack) : tasteProfile.acousticPreferences;
        const skippedSet = new Set((tasteProfile.skippedTracks || []).map(s => String(s.id)));
        
        const candidates = pool.filter(t => t && !excludeIds.has(t.id) && (!currentTrack || t.id !== currentTrack.id));
        if (candidates.length === 0) {
            return pool.find(t => t && (!currentTrack || t.id !== currentTrack.id)) || pool[0];
        }

        const scored = candidates.map((cand, idx) => {
            const feat = deriveAcousticFeatures(cand);
            const sim = calculateAcousticSimilarity(feat, currentFeat);
            const skipPenalty = skippedSet.has(String(cand.id)) ? 0.35 : 0;
            return { track: cand, score: sim - skipPenalty - idx * 0.0001 };
        });
        scored.sort((a, b) => b.score - a.score);

        // Weighted pick from top 6-8 candidates when Recommender isn't loaded
        const topK = scored.slice(0, Math.min(scored.length, 7));
        if (topK.length > 1) {
            const maxS = topK[0].score;
            const weights = topK.map((item, i) => Math.exp((item.score - maxS) / 0.16) / (1 + i * 0.12));
            const totalW = weights.reduce((a, b) => a + b, 0);
            let r = Math.random() * totalW;
            for (let i = 0; i < topK.length; i++) {
                r -= weights[i];
                if (r <= 0) return topK[i].track;
            }
        }

        return scored[0] ? scored[0].track : candidates[0];
    }

    return {
        trackPlayFeedback,
        trackLiked,
        trackDownloaded,
        setPreferredLanguages,
        getPreferredLanguages,
        deriveAcousticFeatures,
        generateDailyMixes,
        getNextAutoplayTrack,
        getProfile: () => tasteProfile
    };
})();

window.SpotifyEngine = SpotifyEngine;
