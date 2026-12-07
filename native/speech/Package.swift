// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "NoteThisSpeech",
    platforms: [.macOS(.v14)],
    products: [.executable(name: "notethis-speech", targets: ["NoteThisSpeech"])],
    dependencies: [
        .package(
            url: "https://github.com/FluidInference/FluidAudio.git",
            revision: "5ce731476a5e815c42635ea79e58bf37642fcb5c",
            traits: ["Diarizer"]
        )
    ],
    targets: [
        .executableTarget(
            name: "NoteThisSpeech",
            dependencies: [.product(name: "FluidAudio", package: "FluidAudio")]
        ),
        .testTarget(name: "NoteThisSpeechTests", dependencies: ["NoteThisSpeech"])
    ]
)
