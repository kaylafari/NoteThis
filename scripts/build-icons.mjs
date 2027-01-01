import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The approved PNG already includes the rounded tile and transparent margin.
// macOS's iconutil packages the standard 16–1024px PNG representations.
if (process.platform !== "darwin")
  throw new Error("Building the .icns icon requires macOS iconutil and sips.");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = await mkdtemp(path.join(tmpdir(), "notethis-icons-"));
function run(command, args) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 60_000,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      `${path.basename(command)} failed: ${result.error?.message || result.stderr}`,
    );
}
try {
  const output = path.join(root, "assets/notethis-icon.png");
  const artwork = path.join(root, "assets/notethis-artwork.png");
  run("/usr/bin/sips", ["-z", "1024", "1024", artwork, "--out", output]);
  run("/usr/bin/sips", [
    "-z",
    "64",
    "64",
    output,
    "--out",
    path.join(root, "public/favicon.png"),
  ]);
  const iconset = path.join(work, "notethis.iconset");
  await mkdir(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    for (const scale of [1, 2]) {
      const filename = `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`;
      run("/usr/bin/sips", [
        "-z",
        String(size * scale),
        String(size * scale),
        output,
        "--out",
        path.join(iconset, filename),
      ]);
    }
  }
  run("/usr/bin/iconutil", [
    "-c",
    "icns",
    iconset,
    "-o",
    path.join(root, "assets/notethis.icns"),
  ]);
  console.log(
    "Built assets/notethis-icon.png and assets/notethis.icns and public/favicon.png from the approved artwork.",
  );
} finally {
  await rm(work, { recursive: true, force: true });
}
