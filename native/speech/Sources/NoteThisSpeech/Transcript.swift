import Foundation

struct Word: Codable, Equatable {
    let text: String
    let start: Double
    let end: Double
}

struct Segment: Codable, Equatable {
    let id: String
    let start: Double
    let end: Double
    let text: String
    let speaker: String?
    let words: [Word]
}

/// Accumulate activity across the entire word, rather than assigning a speaker
/// from one potentially noisy midpoint. Frame probabilities remain local to one
/// recording; they do not identify a person's name or persist voice profiles.
func speakerForWord(_ word: Word, probabilities: [Float], frameSeconds: Double = 0.01) -> String? {
    let speakers = 8
    let frames = probabilities.count / speakers
    guard frames > 0, word.start.isFinite, word.end.isFinite else { return nil }
    let first = max(0, min(frames, Int(floor(word.start / frameSeconds))))
    let last = max(first, min(frames, Int(ceil(max(word.start + frameSeconds, word.end) / frameSeconds))))
    guard first < last else { return nil }
    var activity = Array(repeating: Float(0), count: speakers)
    for frame in first..<last {
        for speaker in 0..<speakers {
            activity[speaker] += probabilities[frame * speakers + speaker]
        }
    }
    guard let best = activity.indices.max(by: { activity[$0] < activity[$1] }),
        activity[best] / Float(last - first) >= 0.5 else { return nil }
    return "Speaker \(best + 1)"
}

func makeSegments(words: [Word], probabilities: [Float]) -> [Segment] {
    var segments: [Segment] = []
    var pending: [Word] = []
    var currentSpeaker: String?
    func flush() {
        guard let first = pending.first, let last = pending.last else { return }
        segments.append(Segment(
            id: "seg-\(segments.count)", start: first.start, end: last.end,
            text: pending.map(\.text).joined(separator: " "),
            speaker: currentSpeaker, words: pending))
        pending.removeAll(keepingCapacity: true)
    }
    for word in words {
        let speaker = speakerForWord(word, probabilities: probabilities)
        let pause = pending.last.map { word.start - $0.end > 1.5 } ?? false
        let longTurn = pending.first.map { word.end - $0.start > 25 } ?? false
        if speaker != currentSpeaker || pause || longTurn { flush() }
        currentSpeaker = speaker
        pending.append(word)
        if word.text.last.map({ ".!?".contains($0) }) == true { flush() }
    }
    flush()
    return segments
}
