/** Compile only at development/package time; end users do not need Swift/Xcode. */
import { spawnSync } from "node:child_process";
import { mkdir, copyFile, chmod, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (process.platform !== "darwin" || process.arch !== "arm64") {
  throw new Error(
    "The Core ML helper must be built on Apple Silicon macOS. Other platforms use the portable speech runtime.",
  );
}
const swift = process.env.NOTETHIS_SWIFT || "swift";
const version = spawnSync(swift, ["--version"], { encoding: "utf8" });
const match = version.stdout?.match(/Swift version (\d+)\.(\d+)/i);
if (
  version.status !== 0 ||
  !match ||
  Number(match[1]) < 6 ||
  (Number(match[1]) === 6 && Number(match[2]) < 2)
) {
  throw new Error(
    "Building NoteThis speech requires Swift 6.2+ (Xcode 26+), or set NOTETHIS_SWIFT to an isolated Swift 6.2+ compiler. Installed users do not need these tools.",
  );
}
const packageDir = path.join(root, "native/speech");
const run = (args) => {
  const result = spawnSync(swift, args, {
    cwd: packageDir,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0)
    throw new Error(
      `Native speech build failed (${result.status ?? result.error?.message}).`,
    );
};
run(["build", "-c", "release", "--product", "notethis-speech"]);
if (process.argv.includes("--test")) run(["test"]);
const output =
  process.argv.find((arg) => arg.startsWith("--output="))?.slice(9) ||
  path.join(root, "build/speech/notethis-speech");
await mkdir(path.dirname(output), { recursive: true });
await copyFile(path.join(packageDir, ".build/release/notethis-speech"), output);
await chmod(output, 0o755);
await copyFile(
  path.join(packageDir, "FluidAudio-LICENSE.txt"),
  path.join(path.dirname(output), "FluidAudio-LICENSE.txt"),
);
await copyFile(
  path.join(packageDir, "NOTICE.md"),
  path.join(path.dirname(output), "NoteThisSpeech-NOTICE.md"),
);
// Diarizer-only dependency traits must not pull in TTS resource bundles. Fail
// packaging if a future dependency update introduces an unhandled runtime bundle.
const bundles = (await readdir(path.join(packageDir, ".build/release"))).filter(
  (name) => name.endsWith(".bundle"),
);
if (bundles.length)
  throw new Error(
    `Unexpected speech resource bundles: ${bundles.join(", ")}. Review packaging before release.`,
  );
const probe = spawnSync(output, ["--probe"], { encoding: "utf8" });
if (probe.status !== 0 || JSON.parse(probe.stdout).backend !== "coreml")
  throw new Error("Native speech runtime probe failed.");
console.log(`Verified native speech helper: ${output}`);
