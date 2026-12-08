# NoteThis native speech bridge

Apple Silicon builds use FluidAudio and Core ML for Parakeet Ultra/Redux and
Nemotron 3 speaker diarization. This is a build-time Swift dependency; installed
users do not install Xcode or Swift. The executable is copied into the packaged
runtime's `bin/notethis-speech`.

Build with Swift 6.2 or newer on macOS:

```sh
node scripts/build-speech.mjs --test
```

`NOTETHIS_SWIFT` can select an isolated compiler. The build pins FluidAudio to
`5ce731476a5e815c42635ea79e58bf37642fcb5c` and enables only its `Diarizer` trait;
unrelated text-to-speech engines and their assets are not bundled.

The helper receives a required `--models-dir` within NoteThis's user data. Only
`--prepare` downloads models. `--check` loads the existing ASR and diarization
models offline, detecting missing/invalid bundles. `--probe` requires no models.
Ultra requires macOS 14; Redux's compressed Core ML encoder requires macOS 15.
Ultra uses Apple's GPU on macOS 14 to avoid observed Sonoma Neural Engine
prediction errors; macOS 15 and later retain FluidAudio's Neural Engine default.
Developers can isolate hardware-specific failures with
`NOTETHIS_SPEECH_COMPUTE=cpu|gpu|neural`; this is not a user-facing setting.

```sh
build/speech/notethis-speech --prepare --model ultra --models-dir /path/to/models
build/speech/notethis-speech --check --model ultra --models-dir /path/to/models
build/speech/notethis-speech recording.wav --model ultra --models-dir /path/to/models
```

The server must decode input with FFmpeg into a local 16 kHz mono PCM WAV first.
The bridge rejects other formats rather than silently applying incorrect timing.
ASR uses FluidAudio's disk-backed long-form path. Diarization feeds five-second
audio buffers into one persistent Nemotron `fast32` stream, including its final
tail; it never resets speaker identities per buffer. Speaker activity is averaged
over each word's measured timestamp span. Silence/low-confidence spans have no
speaker label. Labels identify positions within one recording, not people's names.

Stdout is one JSON result. Framework stdout diagnostics are redirected to stderr.
Safe actionable failures use the `NoteThis speech:` prefix; uploaded file paths
and raw third-party exceptions are not exposed to the renderer.

FluidAudio is Apache-2.0 licensed. Parakeet Ultra/Redux weights are CC-BY-4.0;
Nemotron 3 weights use OpenMDW-1.1. Model weights download separately on demand.
Preserve upstream license/attribution notices when redistributing the runtime.
