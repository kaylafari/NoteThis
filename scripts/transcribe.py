#!/usr/bin/env python3
"""Portable Parakeet + Nemotron bridge. Only the final JSON goes to stdout.

Apple Silicon uses the separate Core ML helper. This bridge selects CUDA when
available, otherwise CPU; it never substitutes a different speech model.
"""
import argparse
import contextlib
import json
import math
import os
from pathlib import Path
import sys
import tempfile
import wave

MODELS = {
    "ultra": ("moondream/parakeet-ultra", "73175eb7aeb0d82f1e2a6b53b3aabc10a90bcd0b"),
    "redux": ("moondream/parakeet-redux", "2bf128600aac4b16946f7ed8372e56117fe5e23b"),
}
DIARIZER = ("nvidia/Nemotron-3-Diarization", "52a432672732425e4c19765b9fec9b5810e6f4ba")
SAMPLE_RATE = 16000


def progress(message):
    print(message, file=sys.stderr, flush=True)


def configure_cache(directory, online=False):
    root = Path(directory).resolve()
    root.mkdir(parents=True, exist_ok=True)
    os.environ["HF_HOME"] = str(root / "huggingface")
    os.environ["HF_HUB_CACHE"] = str(root / "huggingface" / "hub")
    os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
    os.environ["HF_HUB_DISABLE_XET"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    os.environ["HF_HUB_DISABLE_PROGRESS_BARS"] = "1"
    os.environ["HF_HUB_DOWNLOAD_TIMEOUT"] = "180"
    os.environ["HF_HUB_OFFLINE"] = "0" if online else "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "0" if online else "1"
    for key in ("HF_TOKEN", "HUGGING_FACE_HUB_TOKEN", "MOONDREAM_API_KEY"):
        os.environ.pop(key, None)


def choose_device(torch):
    # A CUDA-enabled installation with an unavailable GPU must still work on CPU.
    if torch.cuda.is_available() and torch.cuda.get_device_capability()[0] >= 8:
        return "cuda"
    return "cpu"


def snapshot(spec, online):
    from huggingface_hub import snapshot_download
    repo, revision = spec
    return snapshot_download(
        repo_id=repo, revision=revision, local_files_only=not online, token=False,
        allow_patterns=["config.json", "processor_config.json", "tokenizer.json",
                        "ternary.json", "model.safetensors"],
    )


@contextlib.contextmanager
def redux_cpu_compatibility(model, device):
    """Use the same Redux weights on CPUs without Kestrel's packed kernel.

    Kestrel 0.7.4 intentionally rejects its scalar packed path. Its documented
    dense representation computes the same decoded weights with PyTorch, using
    more RAM. Select that representation only while this one-model worker loads;
    restore the selector even if loading fails. No package files are modified.
    """
    if model != "redux" or device != "cpu":
        yield False
        return
    import torch
    from importlib.metadata import version
    from kestrel_kernels import ternary
    if ternary.ternary_gemm_ready():
        yield False
        return
    if version("kestrel-kernels") != "0.7.4":
        raise RuntimeError("Redux CPU compatibility requires the pinned speech runtime")
    original = ternary.resident_form

    def compatible_form(target):
        return "dense" if torch.device(target).type == "cpu" else original(target)

    try:
        ternary.resident_form = compatible_form
        progress("Preparing Redux CPU compatibility mode (same download; more memory)…")
        yield True
    finally:
        ternary.resident_form = original


def load_speech(model, online=False):
    import torch
    import moondream as md
    local = snapshot(MODELS[model], online)
    device = choose_device(torch)
    with redux_cpu_compatibility(model, device):
        return md.photon(
            MODELS[model][0], model_path=local, device=device,
            dtype=torch.float32 if device == "cpu" else torch.bfloat16,
            cpu_threads=min(os.cpu_count() or 4, 8), single_pass_batch_capacity=1,
        )


def load_diarizer(online=False):
    import torch
    from transformers import AutoModelForAudioFrameClassification, AutoProcessor
    local = snapshot(DIARIZER, online)
    processor = AutoProcessor.from_pretrained(local, local_files_only=True)
    model = AutoModelForAudioFrameClassification.from_pretrained(
        local, local_files_only=True, dtype=torch.float32,
    ).to(choose_device(torch)).eval()
    processor.set_streaming_mode("low_latency")
    return processor, model


def decode_audio(source, destination):
    """Decode locally into PCM WAV; a playlist cannot fetch network resources.

    Stream into a temporary file so eight-hour recordings don't need a second
    complete in-memory PCM copy. Diarization reads it using a memory map.
    """
    import av
    total = 0
    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
    with wave.open(str(destination), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(SAMPLE_RATE)
        with av.open(str(source), options={
            "protocol_whitelist": "file,pipe",
            "format_whitelist": "wav,mp3,mov,matroska,webm,ogg,flac,aac,mpeg,aiff",
        }) as container:
            for frame in container.decode(audio=0):
                frame.pts = None
                for converted in resampler.resample(frame):
                    data = converted.to_ndarray().astype("<i2", copy=False).tobytes()
                    output.writeframesraw(data)
                    total += len(data) // 2
            for converted in resampler.resample(None):
                data = converted.to_ndarray().astype("<i2", copy=False).tobytes()
                output.writeframesraw(data)
                total += len(data) // 2
    if not total:
        raise ValueError("Empty audio")
    return total / SAMPLE_RATE


def audio_chunks(audio, processor):
    """Exact Transformers streaming windows, including short/final recordings."""
    size = len(audio)
    first_size = processor.num_samples_first_audio_chunk
    if size <= first_size:
        yield audio[:], True, True
        return
    yield audio[:first_size], True, False
    mel_frame = processor.num_mel_frames_per_step
    start = processor.audio_chunk_start(mel_frame)
    while start + processor.num_samples_per_audio_chunk < size:
        end = start + processor.num_samples_per_audio_chunk
        yield audio[start:end], False, False
        mel_frame += processor.num_mel_frames_per_step
        start = processor.audio_chunk_start(mel_frame)
    if start < size:
        yield audio[start:], False, True


def diarize(pcm_path, processor, model):
    import numpy as np
    import torch
    # wave's PCM writer emits the standard 44-byte header for this format.
    audio = np.memmap(pcm_path, dtype="<i2", mode="r", offset=44)
    speaker_cache = None
    outputs = []
    processed = 0
    next_progress = 60
    with torch.inference_mode():
        for chunk, first, last in audio_chunks(audio, processor):
            samples = chunk.astype(np.float32) / 32768.0
            inputs = processor(
                samples, sampling_rate=SAMPLE_RATE, is_streaming=True,
                is_first_audio_chunk=first, is_last_audio_chunk=last,
                return_tensors="pt",
            ).to(model.device, dtype=model.dtype)
            result = model(**inputs, speaker_cache=speaker_cache)
            speaker_cache = result.speaker_cache
            # Keep only small eight-channel probabilities on CPU between calls.
            probs = result.logits[0].sigmoid().float().cpu().numpy()
            outputs.append(probs)
            processed += len(probs)
            if processed / 100 >= next_progress:
                progress(f"Identified speakers through {processed / 100:.0f} seconds…")
                next_progress += 60
    return np.concatenate(outputs, axis=0)


def assign_speakers(transcript, probabilities, duration):
    """Split sentence segments whenever word-level speaker assignment changes.

    Overlap is resolved by greatest mean activity over the word. No confident
    activity leaves a word unassigned instead of inventing a speaker.
    """
    import numpy as np
    cumulative = np.vstack([np.zeros((1, probabilities.shape[1])), probabilities.cumsum(axis=0, dtype=np.float64)])
    result = []
    for sentence in transcript.get("segments", []):
        current = None
        for raw in sentence.get("words", []):
            text = str(raw.get("word", raw.get("text", ""))).strip()
            start, end = float(raw["start"]), float(raw["end"])
            if not text or not math.isfinite(start) or not math.isfinite(end) or end < start:
                continue
            start, end = max(0, min(duration, start)), max(0, min(duration, end))
            left = min(len(probabilities), max(0, int(start * 100)))
            right = min(len(probabilities), max(left + 1, int(math.ceil(end * 100))))
            speaker = None
            if right > left:
                activity = (cumulative[right] - cumulative[left]) / (right - left)
                index = int(activity.argmax())
                if activity[index] >= 0.5:
                    speaker = f"Speaker {index + 1}"
            word = {"text": text, "start": start, "end": end}
            if current is None or current.get("speaker") != speaker:
                current = {"id": f"seg-{len(result)}", "start": start, "end": end, "text": text, "words": [word]}
                if speaker:
                    current["speaker"] = speaker
                result.append(current)
            else:
                current["end"] = end
                current["text"] += " " + text
                current["words"].append(word)
        if not sentence.get("words") and str(sentence.get("text", "")).strip():
            raise ValueError("Speech runtime returned text without required word timestamps")
    return {"segments": result, "duration": duration, "timing": "word"}


@contextlib.contextmanager
def library_output_to_stderr():
    """Capture both Python and native runtime logs away from the JSON channel."""
    sys.stdout.flush()
    saved = os.dup(sys.stdout.fileno())
    try:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        with contextlib.redirect_stdout(sys.stderr):
            yield
    finally:
        sys.stderr.flush()
        os.dup2(saved, 1)
        os.close(saved)


def main():
    # Node reads UTF-8 on every platform, including redirected Windows pipes.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser()
    parser.add_argument("audio", nargs="?")
    parser.add_argument("--model", choices=tuple(MODELS), default="ultra")
    parser.add_argument("--models-dir", required=True)
    parser.add_argument("--language", default="")  # Parakeet detects language automatically.
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--prepare", action="store_true")
    modes.add_argument("--check", action="store_true")
    modes.add_argument("--probe", action="store_true")
    args = parser.parse_args()
    if not (args.audio or args.prepare or args.check or args.probe):
        parser.error("provide an audio file, --prepare, --check, or --probe")
    configure_cache(args.models_dir, args.prepare)
    with library_output_to_stderr():
        import torch
        import moondream
        import av
        from transformers import Nemotron3DiarizationForAudioFrameClassification
        if args.probe:
            result = {"backend": "photon", "device": choose_device(torch), "models": list(MODELS), "diarization": "nemotron-3"}
        elif args.prepare or args.check:
            progress(f"{'Preparing' if args.prepare else 'Checking'} Parakeet {args.model.title()}…")
            with load_speech(args.model, args.prepare):
                pass
            progress("Checking Nemotron 3 speaker identification…")
            processor, model = load_diarizer(args.prepare)
            result = {"ready": True, "model": args.model, "diarization": "nemotron-3"}
        else:
            with tempfile.TemporaryDirectory(prefix="notethis-speech-") as temporary:
                pcm = Path(temporary) / "audio.wav"
                duration = decode_audio(args.audio, pcm)
                progress(f"Transcribing with Parakeet {args.model.title()}…")
                with load_speech(args.model) as speech:
                    transcript = speech.transcribe(audio=str(pcm), timestamps="word")
                progress("Identifying speakers with Nemotron 3…")
                processor, model = load_diarizer()
                probabilities = diarize(pcm, processor, model)
                result = assign_speakers(transcript, probabilities, duration)
    json.dump(result, sys.stdout, ensure_ascii=False, allow_nan=False)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        # Explicit developer/CI diagnostic mode; never enabled by the application.
        if os.environ.get("NOTETHIS_SPEECH_DEBUG") == "1":
            import traceback
            traceback.print_exc(file=sys.stderr)
        # Third-party exceptions can include private paths, URLs, and credentials.
        progress(f"NoteThis speech: Local speech processing failed ({type(exc).__name__}). Open Settings → Local setup and prepare the selected Parakeet model and Nemotron 3. Check free space and the installed speech runtime.")
        raise SystemExit(1)
