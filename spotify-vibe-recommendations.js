/**
 * Spotify Vibe Recommendations - Integration Layer
 *
 * Uses Omonk's built-in VibeEngine for intelligent song recommendations with:
 * - No repeated songs (history-based exclusion)
 * - Vibe matching (sad→sad, dance→dance, etc.)
 * - Language preservation (Tamil→Tamil, English→English, Hindi→Hindi)
 * - Era & composer awareness
 *
 * Works with: Spotify tracks, local tracks, or any track metadata
 */

const VibeEngine = (typeof window !== 'undefined' && window.VibeEngine)
  ? window.VibeEngine
  : (typeof module !== 'undefined' && module.exports
    ? require('./vibeEngine.js')
    : null);

// Spotify API integration (optional - if you have Spotify credentials)
class SpotifyVibeRecommendations {
  constructor(options = {}) {
    this.apiBase = options.apiBase || (typeof window !== 'undefined'
      ? (window.API_PREFIX || '')
      : 'http://localhost:3000');
    this.history = options.history || [];
    this.maxHistory = 25;
    this.maxArtistRepeats = 2;
    this.userTaste = options.userTaste || null;
  }

  /**
   * Convert Spotify track object to Omonk track format
   */
  static fromSpotifyTrack(spotifyTrack) {
    return {
      id: spotifyTrack.id || `sp_${spotifyTrack.uri?.split(':').pop()}`,
      title: spotifyTrack.name,
      artist: spotifyTrack.artists?.map(a => a.name).join(', ') || '',
      album: spotifyTrack.album?.name || '',
      duration: Math.round((spotifyTrack.duration_ms || 0) / 1000),
      artwork: spotifyTrack.album?.images?.[0]?.url || '',
      streamUrl: spotifyTrack.preview_url || '',
      spotifyUri: spotifyTrack.uri,
      popularity: spotifyTrack.popularity || 0,
      // These will be inferred by VibeEngine
      language: '',
      mood: '',
      vibe: '',
      bpm: 0,
      energy: 0
    };
  }

  /**
   * Convert Omonk track back to Spotify-like format
   */
  static toSpotifyFormat(omonkTrack) {
    return {
      id: omonkTrack.id,
      name: omonkTrack.title,
      artists: [{ name: omonkTrack.artist }],
      album: {
        name: omonkTrack.album,
        images: omonkTrack.artwork ? [{ url: omonkTrack.artwork }] : []
      },
      duration_ms: (omonkTrack.duration || 0) * 1000,
      preview_url: omonkTrack.streamUrl,
      uri: omonkTrack.spotifyUri || `spotify:track:${omonkTrack.id}`,
      popularity: omonkTrack.popularity || 0,
      _vibeWhy: omonkTrack._vibeWhy,
      _vibeCategory: omonkTrack._vibeCategory
    };
  }

  /**
   * Get next recommendation based on current track
   * Maintains: no repeats, vibe match, language preservation
   */
  async getNextTrack(currentTrack, options = {}) {
    if (!currentTrack) return null;

    // Convert to Omonk format if needed
    const omonkTrack = currentTrack.spotifyUri ?
      SpotifyVibeRecommendations.fromSpotifyTrack(currentTrack) :
      currentTrack;

    // Get candidate pool (can be from search results, library, charts, etc.)
    const catalog = options.catalog || await this._fetchCandidatePool(omonkTrack);

    // Build history with current track
    const history = [...this.history.slice(-this.maxHistory)];
    if (omonkTrack.id) history.push(omonkTrack);

    // Get recommendation using VibeEngine
    const recommendation = VibeEngine.getNextVibeTrack(
      omonkTrack,
      catalog,
      history,
      options.targetLanguage || null
    );

    if (recommendation) {
      // Add to history for next call
      this.history.push(recommendation);
      if (this.history.length > this.maxHistory * 2) {
        this.history = this.history.slice(-this.maxHistory);
      }
    }

    return recommendation ? SpotifyVibeRecommendations.toSpotifyFormat(recommendation) : null;
  }

  /**
   * Get continuous radio queue (multiple tracks)
   */
  async getRadioQueue(seedTrack, count = 20, options = {}) {
    const omonkTrack = seedTrack.spotifyUri ?
      SpotifyVibeRecommendations.fromSpotifyTrack(seedTrack) :
      seedTrack;

    const history = options.history || this.history.slice(-30);

    const queue = await VibeEngine.getVibeRadioQueue(
      omonkTrack,
      count,
      history,
      { signal: options.signal }
    );

    return queue.map(t => SpotifyVibeRecommendations.toSpotifyFormat(t));
  }

  /**
   * Get algorithmic matching tracks (Spotify-style recommendations)
   */
  async getAlgorithmicMatches(seedTrack, count = 15, options = {}) {
    const omonkTrack = seedTrack.spotifyUri ?
      SpotifyVibeRecommendations.fromSpotifyTrack(seedTrack) :
      seedTrack;

    const matches = await VibeEngine.getAlgorithmicMatchingTracks(
      omonkTrack,
      count,
      { signal: options.signal }
    );

    return matches.map(t => SpotifyVibeRecommendations.toSpotifyFormat(t));
  }

  /**
   * Detect vibe category of a track
   */
  detectVibe(track) {
    const omonkTrack = track.spotifyUri ?
      SpotifyVibeRecommendations.fromSpotifyTrack(track) :
      track;
    return VibeEngine.detectVibeCategory(omonkTrack);
  }

  /**
   * Detect language of a track
   */
  detectLanguage(track) {
    const omonkTrack = track.spotifyUri ?
      SpotifyVibeRecommendations.fromSpotifyTrack(track) :
      track;
    return VibeEngine.detectLanguage(omonkTrack);
  }

  /**
   * Check if two tracks are vibe-compatible
   */
  isVibeCompatible(trackA, trackB, strict = true) {
    const vibeA = this.detectVibe(trackA);
    const vibeB = this.detectVibe(trackB);
    return VibeEngine.isVibeCompatible(vibeA, vibeB, strict);
  }

  /**
   * Add track to history (for anti-repeat)
   */
  addToHistory(track) {
    const omonkTrack = track.spotifyUri ?
      SpotifyVibeRecommendations.fromSpotifyTrack(track) :
      track;
    this.history.push(omonkTrack);
    if (this.history.length > this.maxHistory * 2) {
      this.history = this.history.slice(-this.maxHistory);
    }
  }

  /**
   * Set user taste preferences
   */
  setUserTaste(taste) {
    this.userTaste = taste;
  }

  /**
   * Fetch candidate pool from API (local + online)
   */
  async _fetchCandidatePool(seedTrack) {
    try {
      const lang = VibeEngine.detectLanguage(seedTrack) || '';
      const vibe = VibeEngine.detectVibeCategory(seedTrack);
      const vibeKeyword = VibeEngine.getVibeSearchKeyword(vibe);
      const composer = VibeEngine.pickComposerOrPrimaryArtist(seedTrack.artist || '');

      const queries = [];
      if (composer) queries.push(`${composer} ${vibeKeyword}`);
      if (lang) queries.push(`${lang} ${vibeKeyword} hits`);
      queries.push(`${seedTrack.title} ${vibeKeyword}`);

      const allCandidates = [];
      for (const query of queries.slice(0, 3)) {
        const res = await fetch(`${this.apiBase}/api/search?q=${encodeURIComponent(query)}&limit=15`);
        if (res.ok) {
          const data = await res.json();
          const tracks = (data.songs || data.results || data.tracks || []);
          allCandidates.push(...tracks);
        }
      }
      return allCandidates;
    } catch (e) {
      console.warn('[SpotifyVibe] Failed to fetch candidate pool:', e);
      return [];
    }
  }
}

// Auto-expose for browser
if (typeof window !== 'undefined') {
  window.SpotifyVibeRecommendations = SpotifyVibeRecommendations;
}

// Export for Node/CommonJS
if (typeof module !== 'undefined' && module.exports) {
  module.exports = SpotifyVibeRecommendations;
}

export default SpotifyVibeRecommendations;