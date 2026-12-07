/**
 * Usage Examples for Spotify Vibe Recommendations
 *
 * This demonstrates how to use the SpotifyVibeRecommendations class
 * with real Spotify track data.
 */

// Example 1: Basic usage with a Spotify track
async function basicExample() {
  const recommender = new SpotifyVibeRecommendations({
    apiBase: 'http://localhost:3000' // or your deployed URL
  });

  // Spotify track from Web API
  const currentTrack = {
    id: '4uLU6hMCjMI75M1A2tKUQC',
    name: 'Thenpaandi Cheemayi',
    artists: [{ name: 'Ilaiyaraaja' }, { name: 'S. P. Balasubrahmanyam' }],
    album: { name: 'Payanangal Mudivathillai', images: [{ url: '...' }] },
    duration_ms: 285000,
    uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC',
    popularity: 78
  };

  // Get next recommendation (sad Tamil → sad Tamil)
  const nextTrack = await recommender.getNextTrack(currentTrack);
  console.log('Next track:', nextTrack.name, '-', nextTrack.artists[0].name);
  console.log('Why:', nextTrack._vibeWhy);
  console.log('Vibe:', nextTrack._vibeCategory);

  // Add to history for next call
  recommender.addToHistory(nextTrack);
}

// Example 2: Get full radio queue (20 tracks)
async function radioQueueExample() {
  const recommender = new SpotifyVibeRecommendations();

  const seedTrack = {
    id: '123',
    name: 'Arabic Kuthu',
    artists: [{ name: 'Anirudh Ravichander' }],
    album: { name: 'Beast' },
    duration_ms: 240000,
    uri: 'spotify:track:123',
    popularity: 92
  };

  const queue = await recommender.getRadioQueue(seedTrack, 20);
  console.log(`Radio queue (${queue.length} tracks):`);
  queue.forEach((track, i) => {
    console.log(`${i + 1}. ${track.name} - ${track.artists[0].name} [${track._vibeCategory}]`);
  });
}

// Example 3: Algorithmic matching (Discover Weekly style)
async function algorithmicMatchesExample() {
  const recommender = new SpotifyVibeRecommendations();

  const seedTrack = {
    id: '456',
    name: 'Kesariya',
    artists: [{ name: 'Arijit Singh' }],
    album: { name: 'Brahmastra' },
    duration_ms: 260000,
    uri: 'spotify:track:456',
    popularity: 88
  };

  const matches = await recommender.getAlgorithmicMatches(seedTrack, 15);
  console.log('Algorithmic matches:');
  matches.forEach((track, i) => {
    console.log(`${i + 1}. ${track.name} - ${track.artists[0].name} (${track._vibeWhy})`);
  });
}

// Example 4: Language-specific recommendations
async function languageExample() {
  const recommender = new SpotifyVibeRecommendations();

  // Tamil track
  const tamilTrack = {
    id: 'tamil1',
    name: 'Enna Solla Pogirai',
    artists: [{ name: 'A.R. Rahman' }],
    album: { name: 'Kandukondain Kandukondain' },
    uri: 'spotify:track:tamil1'
  };

  // Force Tamil language
  const nextTamil = await recommender.getNextTrack(tamilTrack, {
    targetLanguage: 'tamil'
  });
  console.log('Next Tamil:', nextTamil?.name, '- Language:', recommender.detectLanguage(nextTamil));

  // English track
  const englishTrack = {
    id: 'eng1',
    name: 'Someone Like You',
    artists: [{ name: 'Adele' }],
    album: { name: '21' },
    uri: 'spotify:track:eng1'
  };

  const nextEnglish = await recommender.getNextTrack(englishTrack, {
    targetLanguage: 'english'
  });
  console.log('Next English:', nextEnglish?.name, '- Language:', recommender.detectLanguage(nextEnglish));
}

// Example 5: With user taste preferences
async function withUserTasteExample() {
  const recommender = new SpotifyVibeRecommendations();

  // Set user preferences (learned from listening history)
  recommender.setUserTaste({
    preferredLanguages: ['tamil', 'english'],
    favoriteArtists: ['A.R. Rahman', 'Anirudh Ravichander', 'Taylor Swift', 'The Weeknd'],
    blockedArtists: ['Artist User Dislikes'],
    acousticPreferences: {
      energy: 0.65,
      valence: 0.60,
      danceability: 0.70,
      tempoBpm: 120
    }
  });

  const track = { /* ... */ };
  const next = await recommender.getNextTrack(track);
  // Recommendations will favor favorite artists and match acoustic preferences
}

// Example 6: Continuous playback handler (for a player)
class VibePlayer {
  constructor() {
    this.recommender = new SpotifyVibeRecommendations();
    this.currentTrack = null;
    this.queue = [];
    this.history = [];
  }

  async playTrack(track) {
    this.currentTrack = track;
    this.history.push(track);
    this.recommender.addToHistory(track);

    // Ensure queue has upcoming tracks
    if (this.queue.length < 3) {
      await this.refillQueue();
    }

    // Play track (your audio player logic here)
    console.log(`Now playing: ${track.name} - ${track.artists[0].name}`);
  }

  async refillQueue() {
    if (!this.currentTrack) return;

    const newTracks = await this.recommender.getRadioQueue(
      this.currentTrack,
      10,
      { history: this.history }
    );

    // Filter out already queued/played
    const existingIds = new Set([
      ...this.queue.map(t => t.id),
      ...this.history.map(t => t.id)
    ]);

    const freshTracks = newTracks.filter(t => !existingIds.has(t.id));
    this.queue.push(...freshTracks);
  }

  async next() {
    if (this.queue.length === 0) await this.refillQueue();
    const nextTrack = this.queue.shift();
    if (nextTrack) {
      await this.playTrack(nextTrack);
    }
  }
}

// Run examples
if (typeof window !== 'undefined') {
  window.VibePlayer = VibePlayer;
  window.SpotifyVibeRecommendations = SpotifyVibeRecommendations;
}

export { basicExample, radioQueueExample, algorithmicMatchesExample, languageExample, withUserTasteExample, VibePlayer };