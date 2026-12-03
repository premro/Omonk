//
//  QueueRecommendationEngineTests.swift
//  LosslessMusicAppTests
//
//  Comprehensive test suite validating:
//  1. Melancholic seed track selection (low valence, low energy mood coherence).
//  2. Hard exclusion of already-played tracks.
//  3. Artist fatigue penalty (-0.4).
//  4. Real-time session feedback (downweighting early skipped tracks < 30s).
//  5. Production Audio Player integration snippet.
//

import Foundation
import Testing

// MARK: - Unit Tests

@Suite("QueueRecommendationEngine Tests")
struct QueueRecommendationEngineTests {

    // Helper mock track builder
    static func makeTrack(
        id: String,
        title: String,
        artistId: String,
        artistName: String,
        tempo: Double,
        valence: Double,
        energy: Double,
        acousticness: Double,
        genres: [String],
        embedding: [Float] = []
    ) -> Track {
        return Track(
            id: id,
            title: title,
            artistId: artistId,
            artistName: artistName,
            tempo: tempo,
            valence: valence,
            energy: energy,
            acousticness: acousticness,
            genreTags: genres,
            embedding: embedding
        )
    }

    @Test("Melancholic seed track preserves emotional tone and rejects high-valence track")
    func testMelancholicSeedTrackSelection() async throws {
        // Melancholic seed: low valence (0.20), low energy (0.30), 75 BPM
        let seed = Self.makeTrack(
            id: "seed_1",
            title: "Midnight Rain",
            artistId: "artist_melancholy",
            artistName: "The Nocturnes",
            tempo: 75.0,
            valence: 0.20,
            energy: 0.30,
            acousticness: 0.85,
            genres: ["indie folk", "acoustic", "melancholy"],
            embedding: [0.1, 0.2, 0.8, 0.9]
        )

        // Candidate A: Melancholic ballad (valence 0.25 within +/-0.15 threshold, tempo 78 BPM)
        let melancholicCandidate = Self.makeTrack(
            id: "cand_melancholic",
            title: "Quiet Shadows",
            artistId: "artist_somber",
            artistName: "Somber Strings",
            tempo: 78.0,
            valence: 0.25,
            energy: 0.35,
            acousticness: 0.80,
            genres: ["indie folk", "acoustic"],
            embedding: [0.12, 0.22, 0.78, 0.88]
        )

        // Candidate B: High-energy upbeat dance pop (valence 0.90, energy 0.95, BPM 128)
        let upbeatCandidate = Self.makeTrack(
            id: "cand_upbeat",
            title: "Summer Rave Anthem",
            artistId: "artist_edm",
            artistName: "DJ Sunburst",
            tempo: 128.0,
            valence: 0.90,
            energy: 0.95,
            acousticness: 0.05,
            genres: ["edm", "dance pop"],
            embedding: [0.9, 0.85, 0.1, 0.05]
        )

        let engine = QueueRecommendationEngine(
            session: PlaybackSession(currentSeedTrack: seed),
            candidatePool: [melancholicCandidate, upbeatCandidate]
        )

        // Melancholic guardrail: upbeatCandidate must be filtered out (delta 0.70 > 0.15 limit)
        let upbeatScore = await engine.scoreCandidate(candidate: upbeatCandidate, against: seed)
        #expect(upbeatScore == nil, "High valence pop track must be rejected when seed is melancholic (< 0.45)")

        let melancholicScore = await engine.scoreCandidate(candidate: melancholicCandidate, against: seed)
        #expect(melancholicScore != nil, "Melancholic candidate must score positively")
        #expect(melancholicScore!.score > 0.70)

        let nextTrack = await engine.fetchNextAutoplayTrack()
        #expect(nextTrack?.id == "cand_melancholic")
    }

    @Test("Hard exclusion prevents already played tracks from reappearing")
    func testPlayedHistoryHardExclusion() async throws {
        let trackA = Self.makeTrack(
            id: "track_A",
            title: "Track A",
            artistId: "art_1",
            artistName: "Artist 1",
            tempo: 100.0,
            valence: 0.60,
            energy: 0.60,
            acousticness: 0.50,
            genres: ["pop"]
        )

        let trackB = Self.makeTrack(
            id: "track_B",
            title: "Track B",
            artistId: "art_2",
            artistName: "Artist 2",
            tempo: 102.0,
            valence: 0.62,
            energy: 0.61,
            acousticness: 0.48,
            genres: ["pop"]
        )

        let trackC = Self.makeTrack(
            id: "track_C",
            title: "Track C",
            artistId: "art_3",
            artistName: "Artist 3",
            tempo: 105.0,
            valence: 0.65,
            energy: 0.63,
            acousticness: 0.45,
            genres: ["pop"]
        )

        // Session where trackB was already played
        let session = PlaybackSession(
            playedHistory: [trackB],
            currentSeedTrack: trackA
        )

        let engine = QueueRecommendationEngine(
            session: session,
            candidatePool: [trackB, trackC]
        )

        // trackB is already in playedHistory, so score must be nil
        let scoreB = await engine.scoreCandidate(candidate: trackB, against: trackA)
        #expect(scoreB == nil, "Played tracks must be excluded from scoring")

        let nextTrack = await engine.fetchNextAutoplayTrack()
        #expect(nextTrack?.id == "track_C", "Engine must pick unplayed track C")
    }

    @Test("Artist fatigue applies heavy -0.4 penalty to tracks by recent artists")
    func testArtistFatiguePenalty() async throws {
        let seed = Self.makeTrack(
            id: "seed_x",
            title: "Song 1",
            artistId: "artist_popular",
            artistName: "Popular Artist",
            tempo: 120.0,
            valence: 0.70,
            energy: 0.70,
            acousticness: 0.20,
            genres: ["dance"]
        )

        // Candidate 1: Same artist as seed/last played
        let sameArtistCand = Self.makeTrack(
            id: "cand_same_artist",
            title: "Song 2",
            artistId: "artist_popular",
            artistName: "Popular Artist",
            tempo: 120.0,
            valence: 0.70,
            energy: 0.70,
            acousticness: 0.20,
            genres: ["dance"]
        )

        // Candidate 2: Different artist with similar acoustic characteristics
        let differentArtistCand = Self.makeTrack(
            id: "cand_diff_artist",
            title: "Song 3",
            artistId: "artist_fresh",
            artistName: "Fresh Artist",
            tempo: 120.0,
            valence: 0.70,
            energy: 0.70,
            acousticness: 0.20,
            genres: ["dance"]
        )

        let session = PlaybackSession(
            playedHistory: [seed],
            currentSeedTrack: seed
        )

        let engine = QueueRecommendationEngine(
            session: session,
            candidatePool: [sameArtistCand, differentArtistCand]
        )

        let scoreSame = await engine.scoreCandidate(candidate: sameArtistCand, against: seed)
        let scoreDiff = await engine.scoreCandidate(candidate: differentArtistCand, against: seed)

        #expect(scoreSame != nil)
        #expect(scoreDiff != nil)
        #expect(scoreSame!.breakdown.artistFatiguePenalty == 0.4, "Fatigue penalty must equal 0.4")
        #expect(scoreDiff!.breakdown.artistFatiguePenalty == 0.0, "Fresh artist must incur 0 penalty")
        #expect(scoreDiff!.score > scoreSame!.score, "Fresh artist must outrank fatigued artist")

        let nextTrack = await engine.fetchNextAutoplayTrack()
        #expect(nextTrack?.id == "cand_diff_artist")
    }

    @Test("Early skip (< 30s) downweights acoustic neighborhood in subsequent queue generation")
    func testRealtimeSkipDownweighting() async throws {
        let seed = Self.makeTrack(
            id: "seed_init",
            title: "Base Song",
            artistId: "art_base",
            artistName: "Base",
            tempo: 110.0,
            valence: 0.55,
            energy: 0.55,
            acousticness: 0.40,
            genres: ["rock"],
            embedding: [0.5, 0.5, 0.5, 0.5]
        )

        // User gets recommended a grunge track, but skips it in 8 seconds
        let skippedTrack = Self.makeTrack(
            id: "grunge_1",
            title: "Heavy Grunge",
            artistId: "grunge_band",
            artistName: "Grunge Band",
            tempo: 110.0,
            valence: 0.50,
            energy: 0.90,
            acousticness: 0.10,
            genres: ["grunge"],
            embedding: [0.9, 0.1, 0.1, 0.9]
        )

        // Another candidate in the same acoustic neighborhood as the skipped track
        let neighborTrack = Self.makeTrack(
            id: "grunge_2",
            title: "More Grunge",
            artistId: "grunge_band_2",
            artistName: "Another Grunge",
            tempo: 110.0,
            valence: 0.50,
            energy: 0.88,
            acousticness: 0.12,
            genres: ["grunge"],
            embedding: [0.89, 0.11, 0.12, 0.88]
        )

        let engine = QueueRecommendationEngine(
            session: PlaybackSession(currentSeedTrack: seed),
            candidatePool: [neighborTrack]
        )

        // Score before skip
        let initialScore = await engine.scoreCandidate(candidate: neighborTrack, against: seed)
        #expect(initialScore != nil)
        #expect(initialScore!.breakdown.skipPenalty == 0.0)

        // User skips track after 8.5 seconds (under 30s)
        await engine.recordTrackSkipped(track: skippedTrack, secondsPlayed: 8.5)

        // Score after early skip
        let penalizedScore = await engine.scoreCandidate(candidate: neighborTrack, against: seed)
        #expect(penalizedScore != nil)
        #expect(penalizedScore!.breakdown.skipPenalty > 0.0, "Neighborhood must be penalized after fast skip")
        #expect(penalizedScore!.score < initialScore!.score)
    }
}

// MARK: - Example Audio Player Integration Snippet

/// Example of how a Spotify / YouTube Music style Player integrates with `QueueRecommendationEngine`.
public final class LosslessAudioPlayer: @unchecked Sendable {
    private let engine: QueueRecommendationEngine
    private var currentPlayingTrack: Track?
    private var playbackStartTime: Date?
    private var queue: [Track] = []

    public init(engine: QueueRecommendationEngine) {
        self.engine = engine
    }

    /// Plays a track and starts the playback engagement timer.
    public func play(track: Track) {
        self.currentPlayingTrack = track
        self.playbackStartTime = Date()
        print("▶️ Now Playing: \(track.title) by \(track.artistName)")
    }

    /// Called by the UI or user pressing 'Next' / 'Skip'.
    public func userDidSkipTrack() async {
        guard let current = currentPlayingTrack, let start = playbackStartTime else { return }
        let durationPlayed = Date().timeIntervalSince(start)

        // Send engagement feedback to engine
        await engine.recordTrackSkipped(track: current, secondsPlayed: durationPlayed)

        // Advance to next autoplay track
        await advanceToNextTrack()
    }

    /// Called when the audio stream naturally finishes.
    public func trackPlaybackDidComplete() async {
        guard let current = currentPlayingTrack else { return }
        await engine.recordTrackCompleted(track: current)
        await advanceToNextTrack()
    }

    /// Fetches the next dynamic autoplay track if queue is low.
    public func ensureQueueBuffer() async {
        if queue.count < 3 {
            let nextTracks = await engine.fetchNextAutoplayQueue(count: 3)
            queue.append(contentsOf: nextTracks)
            print("🎛️ Dynamic Autoplay buffer updated: \(queue.map { $0.title })")
        }
    }

    private func advanceToNextTrack() async {
        if queue.isEmpty {
            if let next = await engine.fetchNextAutoplayTrack() {
                play(track: next)
            }
        } else {
            let next = queue.removeFirst()
            play(track: next)
        }
        await ensureQueueBuffer()
    }
}
