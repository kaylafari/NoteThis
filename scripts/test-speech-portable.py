#!/usr/bin/env python3
"""Real portable speech smoke test for Windows/Linux CI (downloads public weights).

Run after installing requirements.txt. By default this tests Redux; pass
--model ultra for the larger model. NOTETHIS_SPEECH_MODELS can point to a
persistent CI cache. The audio is the repository's fictional sample meeting.
"""
import argparse
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
BRIDGE = ROOT / "scripts" / "transcribe.py"
SAMPLE = ROOT / "assets" / "sample-meeting.wav"


def run_stage(stage, model, models_dir, *, offline=False):
    print(f"Portable speech: {model} {stage}…", file=sys.stderr, flush=True)
    args = [sys.executable, str(BRIDGE), "--model", model,
            "--models-dir", str(models_dir)]
    args += [str(SAMPLE)] if stage == "transcribe" else ["--" + stage]
    env = dict(os.environ)
    if offline:
        # Cached checks and inference must not depend on model-host connectivity.
        env.update(HTTP_PROXY="http://127.0.0.1:1", HTTPS_PROXY="http://127.0.0.1:1",
                   ALL_PROXY="http://127.0.0.1:1", NO_PROXY="",
                   http_proxy="http://127.0.0.1:1", https_proxy="http://127.0.0.1:1",
                   all_proxy="http://127.0.0.1:1", no_proxy="")
    result = subprocess.run(args, cwd=ROOT, env=env, capture_output=True,
                            text=True, encoding="utf-8", errors="replace",
                            timeout=45 * 60 if stage == "prepare" else 10 * 60)
    if result.returncode:
        if os.environ.get("NOTETHIS_SPEECH_DEBUG") == "1":
            # Only opt-in CI/developer runs on the fictional fixture expose traces.
            print(result.stderr[-12000:], file=sys.stderr)
        safe = next((line for line in reversed(result.stderr.splitlines())
                     if line.startswith("NoteThis speech:")), "Speech runtime returned no safe diagnostic.")
        raise RuntimeError(f"{model} {stage} failed (exit {result.returncode}). {safe[:500]}")
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError:
        raise RuntimeError(f"{model} {stage} returned invalid JSON.") from None


def valid_time(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def validate_transcript(value):
    duration = value.get("duration")
    assert valid_time(duration) and duration > 0, "Invalid audio duration"
    assert value.get("timing") == "word", "Word timing is required"
    segments = value.get("segments")
    assert isinstance(segments, list) and segments, "The sample transcript is empty"
    count = 0
    speakers = set()
    previous = 0.0
    for segment in segments:
        assert isinstance(segment.get("text"), str) and segment["text"].strip(), "Empty segment text"
        start, end = segment.get("start"), segment.get("end")
        assert valid_time(start) and valid_time(end) and 0 <= start <= end <= duration + 0.01, "Invalid segment timing"
        speaker = segment.get("speaker")
        if speaker is not None:
            assert isinstance(speaker, str) and re.fullmatch(r"Speaker [1-8]", speaker), "Invalid Nemotron speaker label"
            speakers.add(speaker)
        words = segment.get("words")
        assert isinstance(words, list) and words, "A segment has no word timestamps"
        for word in words:
            assert isinstance(word.get("text"), str) and word["text"].strip(), "Empty word text"
            left, right = word.get("start"), word.get("end")
            assert valid_time(left) and valid_time(right), "Non-finite word timestamp"
            assert start - 0.01 <= left <= right <= end + 0.01, "Word lies outside its segment"
            assert left >= previous - 0.1, "Word timestamps go backward"
            previous = left
            count += 1
    assert count >= 10, "Sample transcription is unexpectedly short"
    assert speakers, "Nemotron did not identify any speaker in the spoken sample"
    return {"duration": round(duration, 2), "segments": len(segments),
            "words": count, "speakers": len(speakers)}


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=("ultra", "redux"), default="redux")
    parser.add_argument("--models-dir", default=os.environ.get(
        "NOTETHIS_SPEECH_MODELS", str(ROOT / ".test-data" / "speech-models")))
    args = parser.parse_args()
    models = Path(args.models_dir).resolve()
    probe = run_stage("probe", args.model, models)
    assert probe.get("backend") == "photon", "Expected portable Photon runtime"
    prepared = run_stage("prepare", args.model, models)
    assert prepared.get("ready") is True and prepared.get("model") == args.model, "Preparation did not verify the selected model"
    checked = run_stage("check", args.model, models, offline=True)
    assert checked.get("ready") is True and checked.get("diarization") == "nemotron-3", "Offline readiness check failed"
    result = validate_transcript(run_stage("transcribe", args.model, models, offline=True))
    print(json.dumps({"ok": True, "model": args.model, "device": probe.get("device"),
                      "offline": True, **result}))


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, RuntimeError) as error:
        print(f"NoteThis portable smoke: {error}", file=sys.stderr)
        raise SystemExit(1)
    except subprocess.TimeoutExpired:
        print("NoteThis portable smoke: speech processing timed out.", file=sys.stderr)
        raise SystemExit(1)
    except Exception as error:
        print(f"NoteThis portable smoke: failed ({type(error).__name__}).", file=sys.stderr)
        raise SystemExit(1)
