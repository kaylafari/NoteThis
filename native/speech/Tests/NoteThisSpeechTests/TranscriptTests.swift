import XCTest
@testable import NoteThisSpeech

final class TranscriptTests: XCTestCase {
    func testSpeakerChangeSplitsWithoutLosingWordTimings() {
        var probabilities = Array(repeating: Float(0), count: 200 * 8)
        for frame in 0..<200 { probabilities[frame * 8 + (frame < 100 ? 0 : 1)] = 0.9 }
        let words = [Word(text: "Hello", start: 0.1, end: 0.8), Word(text: "there", start: 1.1, end: 1.8)]
        let segments = makeSegments(words: words, probabilities: probabilities)
        XCTAssertEqual(segments.map(\.speaker), ["Speaker 1", "Speaker 2"])
        XCTAssertEqual(segments.flatMap(\.words), words)
    }

    func testSilenceDoesNotInventSpeakerAndFinalWordSurvives() {
        let words = [Word(text: "uncertain", start: 0, end: 0.2), Word(text: "end", start: 2, end: 2.3)]
        let segments = makeSegments(words: words, probabilities: Array(repeating: 0.1, count: 230 * 8))
        XCTAssertTrue(segments.allSatisfy { $0.speaker == nil })
        XCTAssertEqual(segments.flatMap(\.words), words)
    }

    func testOneNoisyFrameCannotReassignAnEntireWord() {
        var probabilities = Array(repeating: Float(0), count: 100 * 8)
        for frame in 0..<100 { probabilities[frame * 8 + 2] = 0.9 }
        probabilities[50 * 8 + 2] = 0
        probabilities[50 * 8 + 5] = 1
        XCTAssertEqual(speakerForWord(Word(text: "example", start: 0, end: 1), probabilities: probabilities), "Speaker 3")
        XCTAssertNil(speakerForWord(Word(text: "beyond", start: 3, end: 4), probabilities: probabilities))
    }
}
