//
//  QueueRecommendationEngine.swift
//  LosslessMusicApp
//
//  Autonomous, dynamic autoplay queue system inspired by Spotify and YouTube Music.
//  Selects next tracks based on acoustic similarity, session mood coherence,
//  guardrails, artist fatigue mitigation, and real-time user engagement feedback.
//

import Foundation

// MARK: - 1. Data Models

/// Represents a musical track with acoustic features and dense audio embedding.
public struct Track: Sendable, Identifiable, Equatable, Hashable, Codable {
    public let id: String
    public let title: String
    public let artistId: String
    public let artistName: String
    public let tempo: Double          // Beats Per Minute (BPM)
    public let valence: Double        // 0.0 (sad/dark/melancholic) to 1.0 (happy/bright/euphoric)
    public let energy: Double         // 0.0 (calm/chill) to 1.0 (intense/fast/loud)
    public let acousticness: Double   // 0.0 (synthetic/produced) to 1.0 (organic/acoustic)
    public let genreTags: [String]
    public let embedding: [Float]     // Dense vector representation (e.g. 64-d or 128-d acoustic space)

    public init(
        id: String,
        title: String,
        artistId: String,
        artistName: String,
        tempo: Double,
        valence: Double,
        energy: Double,
        acousticness: Double,
        genreTags: [String] = [],
        embedding: [Float] = []
    ) {
        self.id = id
        self.title = title
        self.artistId = artistId
        self.artistName = artistName
        self.tempo = tempo
        self.valence = max(0.0, min(1.0, valence))
        self.energy = max(0.0, min(1.0, energy))
        self.acousticness = max(0.0, min(1.0, acousticness))
        self.genreTags = genreTags
        self.embedding = embedding
    }
}

/// Tracks the active playback session state, user engagement, and history.
public struct PlaybackSession: Sendable, Codable {
    public var playedHistory: [Track]
    public var skippedTrackIDs: Set<String>
    public var completedTrackIDs: Set<String>
    public var currentSeedTrack: Track?

    public init(
        playedHistory: [Track] = [],
        skippedTrackIDs: Set<String> = [],
        completedTrackIDs: Set<String> = [],
        currentSeedTrack: Track? = nil
    ) {
        self.playedHistory = playedHistory
        self.skippedTrackIDs = skippedTrackIDs
        self.completedTrackIDs = completedTrackIDs
        self.currentSeedTrack = currentSeedTrack
    }
}

/// Detailed candidate evaluation score breakdown.
public struct CandidateScoreBreakdown: Sendable, CustomStringConvertible {
    public let trackId: String
    public let vectorSimilarity: Double
    public let bpmScore: Double
    public let valenceScore: Double
    public let energyScore: Double
    public let transitionWeight: Double
    public let artistFatiguePenalty: Double
    public let skipPenalty: Double
    public let finalScore: Double

    public var description: String {
        return String(
            format: "[ScoreBreakdown id=%@ final=%.3f (vec=%.2f, bpm=%.2f, val=%.2f, nrg=%.2f, trans=%.2f, fatigue=-%.2f, skipPen=-%.2f)]",
            trackId, finalScore, vectorSimilarity, bpmScore, valenceScore, energyScore, transitionWeight, artistFatiguePenalty, skipPenalty
        )
    }
}

// MARK: - 2. Recommendation Engine Actor

/// Production-ready Swift Concurrency Actor powering autonomous autoplay queue generation.
public actor QueueRecommendationEngine {

    // MARK: - State Properties
    private var session: PlaybackSession
    private var candidatePool: [String: Track] = [:]
    
    /// Optional co-listening / collaborative filtering transition matrix: [fromTrackId: [toTrackId: score]]
    private var coListeningMatrix: [String: [String: Double]] = [:]

    /// Vector embeddings of tracks skipped under 30 seconds (negative acoustic feedback)
    private var negativeSkipEmbeddings: [[Float]] = []

    // MARK: - Initialization
    public init(
        session: PlaybackSession = PlaybackSession(),
        candidatePool: [Track] = [],
        coListeningMatrix: [String: [String: Double]] = [:]
    ) {
        self.session = session
        for track in candidatePool {
            self.candidatePool[track.id] = track
        }
        self.coListeningMatrix = coListeningMatrix
    }

    // MARK: - Pool & Seed Management
    
    public func setSeedTrack(_ track: Track) {
        self.session.currentSeedTrack = track
        self.candidatePool[track.id] = track
    }

    public func addCandidates(_ tracks: [Track]) {
        for track in tracks {
            self.candidatePool[track.id] = track
        }
    }

    public func setCoListeningScore(from: String, to: String, score: Double) {
        if coListeningMatrix[from] == nil {
            coListeningMatrix[from] = [:]
        }
        coListeningMatrix[from]?[to] = score
    }

    public func getSession() -> PlaybackSession {
        return self.session
    }

    // MARK: - 3. Real-Time Session Feedback

    /// Records that the user listened through a track to completion.
    public func recordTrackCompleted(track: Track) {
        session.completedTrackIDs.insert(track.id)
        if !session.playedHistory.contains(where: { $0.id == track.id }) {
            session.playedHistory.append(track)
        }
        session.currentSeedTrack = track
    }

    /// Records that the user skipped a track.
    /// If skipped within under 30 seconds, immediately registers negative feedback
    /// to down-weight that acoustic neighborhood in subsequent queue evaluations.
    public func recordTrackSkipped(track: Track, secondsPlayed: Double) {
        session.skippedTrackIDs.insert(track.id)
        if !session.playedHistory.contains(where: { $0.id == track.id }) {
            session.playedHistory.append(track)
        }

        // Spotify / YouTube heuristic: Early skip (< 30s) signals negative valence/neighborhood rejection
        if secondsPlayed < 30.0 {
            if !track.embedding.isEmpty {
                negativeSkipEmbeddings.append(track.embedding)
                // Retain recent negative signals to avoid permanent drift
                if negativeSkipEmbeddings.count > 5 {
                    negativeSkipEmbeddings.removeFirst()
                }
            }
        }
    }

    // MARK: - 4. Multi-Factor Scoring Algorithm

    /// Evaluates a candidate track against the current seed track and session history.
    /// Returns nil if the candidate violates hard session guardrails (e.g., already played).
    public func scoreCandidate(
        candidate: Track,
        against seed: Track
    ) -> (score: Double, breakdown: CandidateScoreBreakdown)? {
        
        // --- GUARDRAIL 1: Hard Exclusion (Never replay tracks already in session history) ---
        if session.playedHistory.contains(where: { $0.id == candidate.id }) {
            return nil
        }
        if candidate.id == seed.id {
            return nil
        }

        // --- FACTOR 1: Audio Feature & Vector Embedding Similarity ---
        let vectorSim: Double
        if !seed.embedding.isEmpty && !candidate.embedding.isEmpty {
            vectorSim = Double(cosineSimilarity(seed.embedding, candidate.embedding))
        } else {
            // Fallback acoustic feature similarity if dense embeddings are empty
            let energyDelta = abs(seed.energy - candidate.energy)
            let acousticDelta = abs(seed.acousticness - candidate.acousticness)
            vectorSim = max(0.0, 1.0 - (energyDelta * 0.6 + acousticDelta * 0.4))
        }

        // --- FACTOR 2: BPM Transition Score ---
        // Formula: max(0.0, 1.0 - abs(seed.tempo - cand.tempo) / 30.0)
        let bpmDelta = abs(seed.tempo - candidate.tempo)
        let bpmScore = max(0.0, 1.0 - (bpmDelta / 30.0))

        // --- FACTOR 3: Valence Consistency (Mood Coherence) ---
        // Rule: If seed valence < 0.45 (sad/melancholic/dark), candidate valence must stay within +/- 0.15
        let valenceDelta = abs(seed.valence - candidate.valence)
        if seed.valence < 0.45 && valenceDelta > 0.15 {
            // Melancholic mood guardrail breach: exclude or reject
            return nil
        }
        let valenceScore = max(0.0, 1.0 - valenceDelta)

        // --- FACTOR 4: Energy Consistency ---
        let energyDelta = abs(seed.energy - candidate.energy)
        let energyScore = max(0.0, 1.0 - energyDelta)

        // --- FACTOR 5: Co-occurrence / Transition Weight ---
        let transitionWeight: Double
        if let coScore = coListeningMatrix[seed.id]?[candidate.id] {
            transitionWeight = min(1.0, max(0.0, coScore))
        } else {
            // Fallback: Genre tag Jaccard overlap
            transitionWeight = computeGenreOverlap(seed: seed.genreTags, candidate: candidate.genreTags)
        }

        // --- GUARDRAIL 2: Artist Fatigue Penalty ---
        // Apply heavy penalty (-0.4) if candidate shares artistId with any of the last 2 played tracks
        var artistFatiguePenalty = 0.0
        let recentPlayed = session.playedHistory.suffix(2)
        if recentPlayed.contains(where: { $0.artistId == candidate.artistId }) || seed.artistId == candidate.artistId {
            artistFatiguePenalty = 0.4
        }

        // --- FEEDBACK: Acoustic Neighborhood Skip Penalty ---
        var skipNeighborhoodPenalty = 0.0
        if !candidate.embedding.isEmpty && !negativeSkipEmbeddings.isEmpty {
            var maxSkipSim: Float = 0.0
            for skipEmb in negativeSkipEmbeddings {
                let sim = cosineSimilarity(candidate.embedding, skipEmb)
                if sim > maxSkipSim {
                    maxSkipSim = sim
                }
            }
            // If candidate is very close to a track skipped under 30s, apply proportional penalty
            if maxSkipSim > 0.65 {
                skipNeighborhoodPenalty = Double(maxSkipSim) * 0.45
            }
        }

        // --- Final Composite Scoring Formula ---
        // Weights: VectorSim (35%), BPM (15%), Valence (20%), Energy (10%), Transition/Genre (20%)
        let baseScore = (0.35 * vectorSim)
                      + (0.15 * bpmScore)
                      + (0.20 * valenceScore)
                      + (0.10 * energyScore)
                      + (0.20 * transitionWeight)

        let finalScore = baseScore - artistFatiguePenalty - skipNeighborhoodPenalty

        let breakdown = CandidateScoreBreakdown(
            trackId: candidate.id,
            vectorSimilarity: vectorSim,
            bpmScore: bpmScore,
            valenceScore: valenceScore,
            energyScore: energyScore,
            transitionWeight: transitionWeight,
            artistFatiguePenalty: artistFatiguePenalty,
            skipPenalty: skipNeighborhoodPenalty,
            finalScore: finalScore
        )

        return (score: finalScore, breakdown: breakdown)
    }

    // MARK: - 5. Autoplay Queue Generation

    /// Selects the single best next autoplay track using multi-factor acoustic and session scoring.
    public func fetchNextAutoplayTrack() async -> Track? {
        guard let seed = session.currentSeedTrack ?? session.playedHistory.last else {
            return candidatePool.values.first
        }

        var bestTrack: Track? = nil
        var highestScore: Double = -Double.infinity

        for candidate in candidatePool.values {
            if let scored = scoreCandidate(candidate: candidate, against: seed) {
                if scored.score > highestScore {
                    highestScore = scored.score
                    bestTrack = candidate
                }
            }
        }

        return bestTrack
    }

    /// Generates a sequenced autoplay queue of N tracks, sequentially advancing hypothetical seeds.
    public func fetchNextAutoplayQueue(count: Int) async -> [Track] {
        guard count > 0 else { return [] }
        var selectedQueue: [Track] = []
        var temporaryPlayedHistory = session.playedHistory
        var currentSeed = session.currentSeedTrack ?? temporaryPlayedHistory.last

        guard let initialSeed = currentSeed else {
            return Array(candidatePool.values.prefix(count))
        }

        currentSeed = initialSeed

        for _ in 0..<count {
            guard let seed = currentSeed else { break }

            var bestTrack: Track? = nil
            var highestScore: Double = -Double.infinity

            for candidate in candidatePool.values {
                // Check against temporary session history
                if temporaryPlayedHistory.contains(where: { $0.id == candidate.id }) {
                    continue
                }
                if selectedQueue.contains(where: { $0.id == candidate.id }) {
                    continue
                }

                if let scored = scoreCandidate(candidate: candidate, against: seed) {
                    if scored.score > highestScore {
                        highestScore = scored.score
                        bestTrack = candidate
                    }
                }
            }

            if let chosen = bestTrack {
                selectedQueue.append(chosen)
                temporaryPlayedHistory.append(chosen)
                currentSeed = chosen
            } else {
                break
            }
        }

        return selectedQueue
    }

    // MARK: - 6. Math & Vector Utilities

    /// Computes cosine similarity between two float vectors: dot(A, B) / (|A| * |B|)
    private func cosineSimilarity(_ a: [Float], _ b: [Float]) -> Float {
        guard a.count == b.count, !a.isEmpty else { return 0.0 }
        var dot: Float = 0.0
        var normA: Float = 0.0
        var normB: Float = 0.0

        for i in 0..<a.count {
            dot += a[i] * b[i]
            normA += a[i] * a[i]
            normB += b[i] * b[i]
        }

        let denominator = sqrt(normA) * sqrt(normB)
        if denominator == 0.0 { return 0.0 }
        let sim = dot / denominator
        return max(0.0, min(1.0, sim))
    }

    /// Computes Jaccard similarity index between genre tag sets.
    private func computeGenreOverlap(seed: [String], candidate: [String]) -> Double {
        let setA = Set(seed.map { $0.lowercased().trimmingCharacters(in: .whitespaces) })
        let setB = Set(candidate.map { $0.lowercased().trimmingCharacters(in: .whitespaces) })
        guard !setA.isEmpty && !setB.isEmpty else { return 0.1 } // baseline fallback

        let intersection = setA.intersection(setB)
        let union = setA.union(setB)
        return Double(intersection.count) / Double(union.count)
    }
}
