import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (process.platform === "darwin" && process.arch === "arm64") {
  const result = spawnSync(process.execPath, ["scripts/build-speech.mjs"], { cwd: root, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
  console.log("\nApple Silicon speech runtime is ready. Open NoteThis → Settings → Local setup to download Ultra or Redux and Nemotron 3.");
  process.exit(0);
}
if (process.platform === "darwin") {
  console.error("Local Parakeet speech currently requires an Apple Silicon Mac. The portable runtime supports Windows and Linux; Intel Macs are not supported.");
  process.exit(1);
}
const candidates = process.env.CADENCE_PYTHON
  ? [process.env.CADENCE_PYTHON]
  : ["python3.12", "python3.13", "python3", "python"];
const python = candidates.find(
  (cmd) =>
    spawnSync(
      cmd,
      ["-c", "import sys; assert (3,12) <= sys.version_info[:2] <= (3,13)"],
      { stdio: "ignore" },
    ).status === 0,
);
if (!python) {
  console.error(
    "Install Python 3.12–3.13, then run npm run setup:local again. On macOS: brew install python@3.12 ffmpeg",
  );
  process.exit(1);
}
const run = (cmd, args) => {
  const result = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
};
if (!existsSync(path.join(root, ".venv"))) run(python, ["-m", "venv", ".venv"]);
const executable = path.join(
  root,
  ".venv",
  process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
);
if (spawnSync(executable, ["-c", "import sys; assert (3,12) <= sys.version_info[:2] <= (3,13)"], { stdio: "ignore" }).status !== 0) {
  console.error("The existing .venv uses an incompatible Python. Rename .venv to keep a backup, then run npm run setup:local again with Python 3.12 or 3.13 installed.");
  process.exit(1);
}
run(executable, [
  "-m",
  "pip",
  "install",
  "--disable-pip-version-check",
  "-r",
  "requirements.txt",
]);
console.log(
  `\nParakeet and Nemotron 3 runtimes are ready. In Settings, use Python executable: ${executable}`,
);
console.log(
  "In Settings → Local setup, prepare Ultra or Redux and Nemotron 3 before transcribing. Install Ollama, start it, and run: ollama pull qwen3:0.6b",
);
console.log(
  "Then run npm run desktop. For a browser-only preview, run npm run dev.",
);
