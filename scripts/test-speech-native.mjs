/** Real model smoke test. Downloads public weights; never records the microphone. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const helper =
  process.env.NOTETHIS_SPEECH_BINARY ||
  path.join(root, "build/speech/notethis-speech");
const cache =
  process.env.NOTETHIS_SPEECH_MODELS || path.join(root, "build/speech-models");
const selectedIndex = process.argv.indexOf("--model");
const models =
  selectedIndex < 0 ? ["ultra", "redux"] : [process.argv[selectedIndex + 1]];
assert(
  models.every((model) => ["ultra", "redux"].includes(model)),
  "Use --model ultra or --model redux.",
);
const exec = promisify(execFile);
const env = { ...process.env, HF_HUB_DISABLE_IMPLICIT_TOKEN: "1" };
delete env.HF_TOKEN;
delete env.HUGGING_FACE_HUB_TOKEN;
const run = async (args, timeout = 10 * 60_000) => {
  try {
    const { stdout } = await exec(helper, args, {
      env,
      timeout,
      maxBuffer: 32 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (error) {
    const safe = error.stderr
      ?.split("\n")
      .findLast((line) => line.startsWith("NoteThis speech:"));
    throw new Error(
      safe || `Native speech smoke operation failed: ${args[0]}`,
      { cause: error },
    );
  }
};
assert.equal((await run(["--probe"])).backend, "coreml");
const reports = [];
for (const model of models) {
  const options = ["--model", model, "--models-dir", cache];
  console.log(`Preparing ${model} and Nemotron 3 in the smoke-test cache…`);
  assert.equal((await run(["--prepare", ...options], 45 * 60_000)).ready, true);
  console.log(`Verifying ${model} can load without network access…`);
  // --check uses local-only APIs. A separate process also catches preparation
  // that worked only because a model remained resident in memory.
  assert.equal((await run(["--check", ...options])).ready, true);
  const started = Date.now();
  const transcript = await run([
    path.join(root, "assets/sample-meeting.wav"),
    ...options,
  ]);
  assert.equal(transcript.timing, "word");
  assert(
    transcript.duration > 20 && transcript.duration < 22,
    "Fixture duration must be preserved.",
  );
  assert(
    Array.isArray(transcript.segments) && transcript.segments.length > 0,
    "Expected real transcribed speech.",
  );
  const ids = new Set();
  let count = 0;
  let previousStart = -1;
  const speakers = new Set();
  for (const segment of transcript.segments) {
    assert.equal(typeof segment.id, "string");
    assert(!ids.has(segment.id), "Duplicate transcript segment.");
    ids.add(segment.id);
    assert(segment.text.trim().length > 0 && segment.words.length > 0);
    if (segment.speaker !== undefined && segment.speaker !== null) {
      assert.match(segment.speaker, /^Speaker [1-8]$/);
      speakers.add(segment.speaker);
    }
    assert(Number.isFinite(segment.start) && Number.isFinite(segment.end));
    assert(
      segment.start >= 0 &&
        segment.end >= segment.start &&
        segment.end <= transcript.duration + 0.02,
    );
    for (const word of segment.words) {
      assert.equal(typeof word.text, "string");
      assert(word.text.trim());
      assert(Number.isFinite(word.start) && Number.isFinite(word.end));
      assert(word.start >= previousStart, "Word order moved backward.");
      assert(word.end >= word.start && word.end <= transcript.duration + 0.02);
      assert(word.start >= segment.start && word.end <= segment.end);
      previousStart = word.start;
      count += 1;
    }
  }
  assert(
    count >= 10,
    "Expected words from the meeting fixture, not an empty/placeholder response.",
  );
  assert(
    speakers.size > 0,
    "Nemotron must identify at least one speaker in the spoken fixture.",
  );
  const report = {
    model,
    words: count,
    segments: transcript.segments.length,
    speakers: [...speakers],
    seconds: (Date.now() - started) / 1000,
  };
  reports.push(report);
  console.log(JSON.stringify(report));
}
await mkdir(path.join(root, "build/speech"), { recursive: true });
await writeFile(
  path.join(root, "build/speech/smoke-results.json"),
  JSON.stringify(reports, null, 2) + "\n",
);
console.log("Native speech smoke checks passed.");
