# NoteThis setup and developer guide

A local-first desktop meeting recorder: capture microphone + computer audio, upload recordings, replay words in sync with audio, generate meeting notes and action items, and ask questions grounded in the transcript.

![NoteThis transcript playback](notethis-workspace.png)

## Open an already configured installation

Open **Launch NoteThis.command** in the project folder, or:

```sh
npm run desktop
```

The double-click launcher opens the packaged macOS application and starts the project-local Ollama runtime when available and no Ollama service is already listening. `npm run desktop` builds and opens the development version. Rebuild the packaged application after changing source code:

```sh
npm run setup:signing # once on this Mac; future packages reuse this identity
npm run package
node scripts/launch.mjs --packaged
```

Opening the `.app` directly requires your local Ollama service to be running; the `.command` launcher handles the project-local runtime for you. API-key providers can be used without Ollama. On first recording, allow the macOS microphone/system-audio prompts. Use the live source meters to confirm both voices are arriving. See [recording setup](recording.md).

## Fresh setup

For the downloadable app with bundled dependencies, see the [installer guide](installer.md). The instructions below are for developers comfortable using Terminal. Clone the public repository, then open Terminal in the `AIMeetingNotes` folder. Run the commands below from that folder. Installing prerequisites with `brew` requires Homebrew to be installed first.


Requirements: Node.js 22.12+ (24 recommended), Python 3.12–3.13 on Windows/Linux, Swift 6.2+ and a macOS 15+ SDK for building the Mac speech helper, FFmpeg, and Ollama for local meeting intelligence. macOS 14.2+ is recommended for native system-audio capture; this project targets Apple Silicon by default.

```sh
npm ci
# macOS, when these dependencies are missing:
brew install python@3.12 ffmpeg
npm run setup:local
# Install and start Ollama from https://ollama.com/download
ollama pull qwen3:0.6b
npm run desktop
```

On Apple Silicon, `npm run setup:local` compiles the Core ML helper. On Windows/Linux it installs the portable Python dependencies into `.venv` (Windows uses `Scripts/python.exe`). In **Settings → Local setup**, prepare the selected Ultra/Redux model and Nemotron 3. Only this preparation downloads weights; transcription subsequently runs offline. See `native/speech/README.md` for the pinned build and `requirements.txt` for portable dependency pins.

After confirming the app works, close the development app and run `npm run setup:signing` once and then `npm run package` to create the Mac application. Future launches can use **Launch NoteThis.command**. Keep the project folder and its local dependencies in place; this development package does not include Python or the Ollama service. The separate `npm run installer` build bundles these runtimes. Model weights are downloaded separately in either case. Start the separately installed Ollama app before launching NoteThis unless a project-local runtime has been configured.

Default models:

- **Speech:** Parakeet Ultra by default, or smaller Redux; both use Nemotron 3 for diarization and preserve word timestamps.
- **Meeting intelligence:** open-weight Qwen3 `0.6b` through Ollama, chosen for a small initial footprint. For better reasoning and summaries, select and pull `qwen3:4b`, `llama3.2:3b`, or `gemma3:4b` if memory and disk space allow.

The small default LLM can miss nuance. Review summaries, owners, and deadlines against the transcript; citations let you jump to supporting audio.

## Use

1. **Record meeting:** choose microphone, system audio, or both. Start, pause/resume, finish, then save. Headphones reduce echo when using both sources. Recording begins only after you click Start and grant the needed permissions.
2. **Import audio:** choose or drop WAV, MP3, M4A, WebM, OGG, FLAC, AAC, MP4, or AIFF. Original audio is stored locally before processing.
3. **Review transcript:** play/pause, seek, change playback speed, search, and follow highlighted words. Click a word or timestamp to seek. Timing from text-only providers is explicitly labeled estimated.
4. **Review notes:** read the summary and decisions, check off actions, and jump to source evidence where supplied.
5. **Ask this meeting:** questions use transcript evidence and recent chat context; transcript citations are clickable. For very long calls the assistant uses relevant excerpts and discloses that it has excerpts.
6. **Export:** download meeting notes and transcript as Markdown. The sample button adds an explicitly labeled synthetic meeting for trying the UI without recording anyone.

Recording is live; transcription and notes run after saving. It does not stream a live transcript during the call. Recording bytes remain in memory until saved, so keep the app open. The app asks before discarding an unsaved recording. Once saved, audio persists even when processing fails; retry transcription or summary after fixing the model connection.

## Providers and browser sign-in

Speech settings offer only Ultra and Redux. The host chooses Core ML on supported Apple Silicon Macs or the portable Python runtime on Windows/Linux. See [speech models](providers.md) for sizes and platform requirements.

LLM API adapters come from the installed `@mariozechner/pi-ai` dependency used by OpenClaw. Model choices are queried from the connected account or provider where supported, with explicit labels for bundled fallback suggestions. ChatGPT subscription choices come from its authenticated Codex catalog; a refresh replaces obsolete bundled entries. See [model discovery](model-discovery.md). Its installed OAuth registry exposes browser sign-in for **Anthropic, OpenAI Codex, and GitHub Copilot**. Account access, subscriptions, and provider support still apply. Choose a provider in Settings, click Sign in, open its external browser flow, and complete a callback/code prompt if requested. New credentials belong to NoteThis; existing OpenClaw credentials are not read or modified. If the browser cannot open, the sign-in panel displays the error and offers a copyable link. See [browser sign-in troubleshooting and verification](browser-signin-fix.md).

**LLM browser sign-in is separate from local speech.** Ultra, Redux, and Nemotron do not need an account. Custom OpenAI-compatible servers (including LM Studio) accept a model ID and base URL. Infrastructure-specific integrations such as AWS Bedrock, Vertex, and Azure are not exposed as single-key providers.

In **Settings → Language model**, optional web search adds external sources to **Ask this meeting** when the selected model reports support. Optional summary diagrams generate a useful model, tree, or process visual when an image-capable model is selected. Both switches start off, disclose what is sent to the named service, and reset when you change providers. Current adapters support web search through ChatGPT/Codex, OpenAI, and OpenRouter, and image output through OpenRouter; missing capability metadata keeps the relevant feature unavailable. See [model discovery and feature settings](model-discovery.md) for details.

See [provider support and source references](providers.md) for exact capabilities, timing limitations, and authentication details.

## Local data and privacy

- Meetings, original audio, notes, and chats live in `~/Library/Application Support/Cadence` on macOS. Use `CADENCE_DATA_DIR` for a separate development workspace.
- Desktop credentials use Electron `safeStorage`, backed by the operating system credential store. Browser-only development uses AES-GCM with a permission-restricted local key file; this is not protection against another process running as the same user.
- The renderer receives only configured-key names, never raw stored secrets.
- The server binds to `127.0.0.1`, checks local host/origin, requires an application header for mutations, and sends a restrictive Content Security Policy in the built app.
- Source Git excludes recordings, credentials, model weights, local runtimes, dependencies, and generated application bundles. Only the explicitly generated sample audio is tracked.
- Selecting a cloud STT provider sends audio to it. Selecting a cloud LLM sends transcript evidence and chat prompts to it. Local providers keep inference on this device. Model downloads and OAuth sign-in require network access.
- Audio decoding allows only file/pipe protocols. Cloud recordings are split into five-minute audio chunks. Files are limited to 1 GB and eight hours; large local recordings also require adequate memory.
- A workspace lock prevents running the development server and desktop app against the same data simultaneously. Close one or set a separate `CADENCE_DATA_DIR`.

## Development and verification

```sh
npm run dev          # browser preview 127.0.0.1:4317, API 127.0.0.1:4318
npm run typecheck
npm test             # storage, API workflow, providers, OAuth, recorder, locks
npm run test:local    # real Parakeet/Nemotron + Ollama pipeline on the synthetic sample
npm run test:audio    # real Electron Web Audio/MediaRecorder synthetic two-source test
npm run test:browser-launch # verifies native OS browser handoff; opens harmless test tabs
npm run build        # React + desktop main/preload + local server
npm run package      # Apple Silicon .app under release/
```

The synthetic encoder test uses generated tones, not your microphone or actual system audio. It verifies both tones survive mixing and encoding and that no video is saved. Browser-only preview capture depends on browser/OS sharing support; use the desktop app for computer-wide call audio.

Cloud providers are contract-tested with mocked responses. Actual provider billing/account access and OS microphone/system-audio permission grants need verification with your account and device. A persistent local signing identity is used for personal builds; Apple Developer ID signing/notarization for public redistribution is not configured. See [permission persistence](permissions-persistence.md).

Architecture: React + TypeScript/Vite renderer; isolated Electron main/preload; localhost Express API; atomic local JSON records; Core ML / portable Python Parakeet and Nemotron bridges; Ollama and pi-ai adapters. Background jobs run sequentially to limit local model contention. See [verification notes](verification.md) for the final observed checks.

## NoteThis branding and existing installations

NoteThis is the renamed Cadence app. The existing storage directory and application identifier are retained so saved meetings, settings, and connections remain available. Use **Launch NoteThis.command**; the old launcher forwards to it. The interface uses white, neutral gray, and restrained warm beige, with an original closed calligraphy pen-cap mark.
