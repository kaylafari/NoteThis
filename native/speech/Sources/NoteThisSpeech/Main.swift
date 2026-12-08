import AVFoundation
import CoreML
import Darwin
import FluidAudio
import Foundation

private let revision = "5ce731476a5e815c42635ea79e58bf37642fcb5c"

private struct SpeechError: Error, LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

private func progress(_ message: String) {
    FileHandle.standardError.write(Data((message + "\n").utf8))
}

private struct Arguments {
    var model = "ultra"
    var modelsDirectory: URL?
    var audio: URL?
    var language: Language?
    var mode = "transcribe"

    init(_ args: [String]) throws {
        var index = 0
        while index < args.count {
            let arg = args[index]
            switch arg {
            case "--prepare", "--check", "--probe":
                guard mode == "transcribe" else { throw SpeechError(message: "Choose one operation.") }
                mode = String(arg.dropFirst(2))
            case "--model", "--models-dir", "--language":
                index += 1
                guard index < args.count else { throw SpeechError(message: "Missing option value.") }
                let value = args[index]
                if arg == "--model" { model = value }
                if arg == "--models-dir" { modelsDirectory = URL(fileURLWithPath: value, isDirectory: true) }
                if arg == "--language", !value.isEmpty {
                    guard let hint = Language(rawValue: value) else { throw SpeechError(message: "Unsupported language hint. Use automatic language detection.") }
                    language = hint
                }
            default:
                guard !arg.hasPrefix("--"), audio == nil else { throw SpeechError(message: "Unknown argument.") }
                audio = URL(fileURLWithPath: arg)
            }
            index += 1
        }
        guard ["ultra", "redux"].contains(model) else { throw SpeechError(message: "Choose Ultra or Redux.") }
        if mode != "probe", modelsDirectory == nil { throw SpeechError(message: "A model cache directory is required.") }
        if mode == "transcribe", audio == nil { throw SpeechError(message: "An audio file is required.") }
        if model == "redux", mode != "probe" {
            guard #available(macOS 15, *) else { throw SpeechError(message: "Redux acceleration requires macOS 15 or newer. Choose Ultra or update macOS.") }
        }
    }
}

@main
struct Main {
    static func main() async {
        // Framework diagnostics occasionally use stdout. Keep stdout exclusively
        // JSON by reserving its descriptor before redirecting framework output.
        let output = FileHandle(fileDescriptor: dup(STDOUT_FILENO), closeOnDealloc: true)
        dup2(STDERR_FILENO, STDOUT_FILENO)
        var stage = "reading options"
        do {
            let args = try Arguments(Array(CommandLine.arguments.dropFirst()))
            if args.mode == "probe" {
                try emit(["backend": "coreml", "revision": revision, "diarization": "nemotron-3"], to: output)
                return
            }
            let cache = args.modelsDirectory!
            let version: AsrModelVersion = args.model == "redux" ? .redux : .ultra
            let repo: Repo = args.model == "redux" ? .parakeetRedux : .parakeetUltra
            let asrDirectory = cache.appendingPathComponent(repo.folderName, isDirectory: true)
            let diarizationDirectory = cache.appendingPathComponent(Repo.nemotron3Diarization.folderName, isDirectory: true)
            let config = Nemotron3Config.fast32
            let asrConfiguration = AsrModels.defaultConfiguration()
            // Sonoma's ANE runtime can load these graphs but fail/hang during
            // prediction (E5RT error 10). Use Apple's GPU on macOS 14; newer
            // systems retain FluidAudio's Neural Engine default. An explicit
            // developer override supports diagnosing a specific device.
            let computeOverride = ProcessInfo.processInfo.environment["NOTETHIS_SPEECH_COMPUTE"]
            if computeOverride == "cpu" { asrConfiguration.computeUnits = .cpuOnly }
            else if computeOverride == "gpu" { asrConfiguration.computeUnits = .cpuAndGPU }
            else if computeOverride == "neural" { asrConfiguration.computeUnits = .cpuAndNeuralEngine }
            else if #available(macOS 15, *) { /* Keep the Neural Engine default. */ }
            else { asrConfiguration.computeUnits = .cpuAndGPU }
            let diarizationUnits: MLComputeUnits = computeOverride == nil ? .all : asrConfiguration.computeUnits
            if args.mode == "prepare" {
                stage = "preparing speech models"
                progress("Preparing Parakeet \(args.model.capitalized)…")
                _ = try await AsrModels.downloadAndLoad(to: asrDirectory, configuration: asrConfiguration, version: version, encoderComputeUnits: asrConfiguration.computeUnits)
                stage = "preparing speaker detection"
                progress("Preparing Nemotron 3 speaker detection…")
                _ = try await Nemotron3Models.loadFromHuggingFace(config: config, cacheDirectory: cache, computeUnits: diarizationUnits)
                try emit(["ready": true], to: output)
                return
            }
            // No network requests occur in check/transcribe: model preparation is
            // explicit, and interrupted downloads fail before touching the audio.
            stage = "loading speech models"
            progress("Loading Parakeet \(args.model.capitalized)…")
            let models = try AsrModels.loadLocal(from: asrDirectory, version: version, configuration: asrConfiguration, encoderComputeUnits: asrConfiguration.computeUnits)
            stage = "loading speaker detection"
            progress("Loading Nemotron 3…")
            let marker = try String(contentsOf: diarizationDirectory.appendingPathComponent(ModelNames.Nemotron3.weightsVersionFile), encoding: .utf8)
            guard marker.trimmingCharacters(in: .whitespacesAndNewlines) == ModelNames.Nemotron3.weightsVersion else {
                throw SpeechError(message: "Nemotron 3 needs preparation. Open Settings → Local setup.")
            }
            let modelURL = diarizationDirectory.appendingPathComponent(config.hubSubdirectory).appendingPathComponent(config.modelFileName)
            let mlConfig = MLModelConfiguration()
            mlConfig.computeUnits = diarizationUnits
            let diarizationModel = try MLModel(contentsOf: modelURL, configuration: mlConfig)
            let silence = try Data(contentsOf: diarizationDirectory.appendingPathComponent(ModelNames.Nemotron3.silenceEmbeddingFile))
            guard silence.count == 512 * MemoryLayout<Float>.size else { throw SpeechError(message: "Nemotron 3 cache is incomplete. Prepare local AI again.") }
            let silenceValues = silence.withUnsafeBytes { bytes in
                (0..<512).map { Float(bitPattern: UInt32(littleEndian: bytes.loadUnaligned(fromByteOffset: $0 * 4, as: UInt32.self))) }
            }
            let diarizerModels = try Nemotron3Models(config: config, model: diarizationModel, silenceEmbedding: silenceValues)
            if args.mode == "check" {
                try emit(["ready": true], to: output)
                return
            }
            stage = "reading audio"
            let audio = args.audio!
            let file = try AVAudioFile(forReading: audio)
            guard file.processingFormat.sampleRate == 16000, file.processingFormat.channelCount == 1 else {
                throw SpeechError(message: "The speech bridge requires a 16 kHz mono WAV file.")
            }
            let duration = Double(file.length) / 16000
            guard duration > 0 else { throw SpeechError(message: "The audio file is empty.") }
            stage = "transcribing audio"
            progress("Transcribing with Apple \(asrConfiguration.computeUnits == .cpuAndGPU ? "GPU" : asrConfiguration.computeUnits == .cpuOnly ? "CPU" : "Neural Engine")…")
            let manager = AsrManager()
            try await manager.loadModels(models)
            await manager.setWindowHandler { window in
                progress("Transcribing audio: window \(window.index + 1) of \(window.windowCount)…")
            }
            var decoder = try TdtDecoderState()
            let result = try await manager.transcribe(audio, decoderState: &decoder, language: args.language)
            let words = buildWordTimings(from: result.tokenTimings ?? []).filter {
                !$0.word.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    && $0.startTime.isFinite && $0.endTime.isFinite
            }.map {
                Word(text: $0.word, start: min(duration, max(0, $0.startTime)), end: min(duration, max(0, max($0.startTime, $0.endTime))))
            }
            guard !words.isEmpty || result.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                throw SpeechError(message: "Transcription did not return word timestamps. Retry the recording.")
            }
            stage = "identifying speakers"
            progress("Identifying speakers with Nemotron 3…")
            let diarizer = Nemotron3Diarizer(config: config, models: diarizerModels)
            var probabilities: [Float] = []
            let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 16000 * 5)!
            while file.framePosition < file.length {
                try file.read(into: buffer)
                guard buffer.frameLength > 0, let channel = buffer.floatChannelData?[0] else { break }
                diarizer.appendAudio(Array(UnsafeBufferPointer(start: channel, count: Int(buffer.frameLength))))
                for chunk in try diarizer.processBufferedAudio() { probabilities.append(contentsOf: chunk.probabilities) }
            }
            for chunk in try diarizer.finishStream() { probabilities.append(contentsOf: chunk.probabilities) }
            struct Transcript: Encodable {
                let segments: [Segment]
                let duration: Double
                let timing = "word"
            }
            try emit(Transcript(segments: makeSegments(words: words, probabilities: probabilities), duration: duration), to: output)
        } catch {
            // Don't expose uploaded paths, download URLs, or environment secrets.
            let code = (error as NSError).code
            progress("NoteThis speech: " + ((error as? SpeechError)?.message ?? "Local speech processing failed while \(stage) (code \(code)). Prepare local AI in Settings, then retry; check free disk space and macOS compatibility."))
            exit(1)
        }
    }

    private static func emit<T: Encodable>(_ value: T, to output: FileHandle) throws {
        output.write(try JSONEncoder().encode(value))
        output.write(Data("\n".utf8))
    }
}
