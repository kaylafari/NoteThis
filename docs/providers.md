# Models and local speech

The speech picker offers exactly **Ultra** (default, better accuracy) and **Redux** (smaller, lower accuracy). Both provide measured word timestamps and use **Nemotron 3** for up to eight speaker labels. Language detection is automatic. Labels are local to one recording; they are not real names or cross-recording voice identification.

| Host runtime | Ultra model | Redux model | Shared Nemotron model |
| --- | --- | --- | --- |
| Apple Silicon / Core ML | about 630 MB | about 220 MB | about 190 MB |
| Windows x64 / Linux x64 or ARM64 | about 1,256 MB | about 179 MB | about 397 MB |

These are approximate model-file sizes, not installed application size or RAM requirements. Core ML uses the Neural Engine/GPU; Ultra requires macOS 14 and Redux macOS 15. The portable runtime selects supported CUDA hardware or CPU automatically. Intel Macs are currently unsupported by the portable dependency distribution. Runtime metadata is determined by the backend host, never browser user-agent strings.

On CPUs without Redux's optimized integer instructions, the portable runtime expands the same compressed weights in memory for ordinary CPU inference. The download stays small, but this fallback uses more RAM and runs slower than the optimized path. Redux's smaller download does not guarantee lower peak memory usage on every computer.

Choose **Prepare local AI** after selecting a model. Only preparation may download weights; both transcription and model checks are offline. Interrupted preparation is retryable. Switching a model invalidates its ready status and does not delete the previous cache. Saved Whisper/cloud settings migrate to Ultra while recordings, transcripts, LLM preferences, and credentials remain in place. Retired cloud speech adapters remain internal compatibility code, but are not offered in Settings.

Local audio is decoded with a file/pipe protocol allowlist into 16 kHz mono PCM. The native helper processes long audio with one persistent Nemotron speaker cache, and aligns each word to its strongest speaker activity. Low-confidence spans remain unlabeled. Both runtimes fail if required timestamps are absent rather than inventing karaoke timing. The original recording is retained if processing fails.

The maximum recording duration remains eight hours. Allow additional processing time on CPU. Speech models do not provide meeting summaries: the default meeting intelligence remains Ollama/Qwen3 0.6B, with other LLM providers below.

## Language models and browser login

The installed `@mariozechner/pi-ai` dependency supplies the language-model catalog and provider protocols used by OpenClaw, including OpenAI, Anthropic, Google, Groq, Mistral, OpenRouter, DeepSeek, xAI, Cerebras, Fireworks, Hugging Face, and others. The app includes every catalog provider that can operate with its API-key/browser settings. AWS Bedrock, Google Vertex, Azure, and Cloudflare infrastructure-specific providers are omitted because they require additional project, deployment, or identity configuration.

The current pi-ai OAuth registry supplies these browser flows:

- ChatGPT Plus/Pro (OpenAI Codex provider).
- Anthropic Claude Pro/Max.
- GitHub Copilot, including an optional enterprise domain prompt.

Browser flows use pi-ai's own provider-specific PKCE, callback, or device-code implementation. Credentials belong to this app's configured secret store. Refresh tokens are persisted after refresh; disconnect removes the app's saved credentials. Public polling responses contain only sign-in progress, URLs, and instructions. Sessions expire after ten minutes. The app allows one active browser flow at a time to avoid local callback port conflicts.

Account access and provider policy still determine whether a subscription can be used with each adapter. These flows are not a claim that every OpenClaw auth plugin is supported: OpenClaw adds provider-specific integrations beyond pi-ai, and those extra integrations are not copied into this app. Google here uses an API key, not an invented Google OAuth flow.

For Ollama, pull the model you select, e.g. `ollama pull qwen3:0.6b`. For LM Studio or another local server, select **OpenAI-compatible server**, supply the full `/v1` base URL and model ID, and leave the key empty if the server does not require authentication. HTTP is allowed only on loopback; remote custom endpoints require HTTPS. OAuth credentials cannot be sent to arbitrary custom endpoints.

## Optional web search and summary diagrams

See [model discovery and feature settings](model-discovery.md) for capability checks, provider-specific opt-ins, supported adapters, citations, and diagram generation. Provider protocol tests use synthetic responses; passing them does not verify a particular account’s quota or a live generation request.

## Source references

- [OpenClaw batch media provider matrix](https://github.com/openclaw/openclaw/blob/main/docs/nodes/media-understanding.md)
- [OpenClaw OpenRouter audio request implementation](https://github.com/openclaw/openclaw/blob/main/extensions/openrouter/media-understanding-provider.ts)
- [OpenClaw DeepInfra speech defaults](https://github.com/openclaw/openclaw/blob/main/extensions/deepinfra/media-models.ts)
- [OpenClaw SenseAudio endpoint and model](https://github.com/openclaw/openclaw/blob/main/extensions/senseaudio/media-understanding-provider.ts)
- [OpenClaw ElevenLabs speech adapter](https://github.com/openclaw/openclaw/blob/main/extensions/elevenlabs/media-understanding-provider.ts)
- [OpenClaw Mistral speech adapter](https://github.com/openclaw/openclaw/blob/main/extensions/mistral/media-understanding-provider.ts)
- [OpenClaw Google inline audio adapter](https://github.com/openclaw/openclaw/blob/main/extensions/google/media-understanding-provider.ts)
- [xAI native speech API and multipart ordering](https://docs.x.ai/developers/model-capabilities/audio/speech-to-text)
- [faster-whisper implementation and word timestamps](https://github.com/SYSTRAN/faster-whisper)
- [pi-ai package and source repository](https://www.npmjs.com/package/@mariozechner/pi-ai)

The application code is an independent integration. OpenClaw was read as a protocol reference; its application code and user state were not copied.
