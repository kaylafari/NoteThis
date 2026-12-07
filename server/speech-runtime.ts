import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isSpeechModel } from "../shared/speech.js";

export function defaultDataDirectory(
  platform: NodeJS.Platform = process.platform,
) {
  if (platform === "win32")
    return path.join(
      process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"),
      "NoteThis",
    );
  if (platform === "linux")
    return path.join(
      process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"),
      "NoteThis",
    );
  // Preserve the established macOS profile name for existing installations.
  return path.join(os.homedir(), "Library", "Application Support", "Cadence");
}

export function speechRuntimeInfo(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  release = os.release(),
) {
  const coreml =
    platform === "darwin" &&
    arch === "arm64" &&
    Number(release.split(".")[0]) >= 23;
  const portableSupported =
    (platform === "win32" && arch === "x64") ||
    (platform === "linux" && ["x64", "arm64"].includes(arch));
  const supported = coreml || portableSupported;
  const unsupported =
    "Local speech requires Apple Silicon with macOS 14+, Windows x64, or Linux x64/ARM64. Intel Macs are not supported by this runtime.";
  const diarizationMb = coreml ? 190 : 397;
  return {
    backend: coreml ? ("coreml" as const) : ("photon" as const),
    platform,
    arch,
    diarizationMb,
    supported,
    description: !supported
      ? unsupported
      : coreml
        ? "Apple Silicon: Core ML uses the Neural Engine and GPU. Redux requires macOS 15 or later."
        : "Local portable runtime: uses a supported GPU when available, otherwise CPU. Runtime dependencies require additional space.",
    models: (["ultra", "redux"] as const).map((id) => {
      const downloadMb = coreml
        ? id === "ultra"
          ? 630
          : 220
        : id === "ultra"
          ? 1256
          : 179;
      return {
        supported:
          supported &&
          !(coreml && id === "redux" && Number(release.split(".")[0]) < 24),
        unavailableReason: !supported
          ? unsupported
          : coreml && id === "redux" && Number(release.split(".")[0]) < 24
            ? "Requires macOS 15 or later; Ultra works on this Mac."
            : undefined,
        id,
        name: `Parakeet ${id === "ultra" ? "Ultra" : "Redux"}`,
        downloadMb,
        totalMb: downloadMb + diarizationMb,
        description:
          id === "ultra"
            ? "More storage · better accuracy · recommended"
            : "Less storage · lower accuracy",
      };
    }),
  };
}

export type SpeechCommandOptions = {
  model: string;
  pythonPath?: string;
  dataDir?: string;
  runtimeDir?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  release?: string;
};
/** Resolve by the host running inference, never by a browser user-agent. */
export function speechCommand(
  options: SpeechCommandOptions,
  mode: "probe" | "check" | "prepare" | { audio: string },
) {
  if (!isSpeechModel(options.model))
    throw new Error("Choose Parakeet Ultra or Redux in Settings.");
  const platform = options.platform ?? process.platform;
  const runtime = speechRuntimeInfo(platform, options.arch, options.release);
  if (!runtime.supported) throw new Error(runtime.description);
  if (
    runtime.backend === "coreml" &&
    options.model === "redux" &&
    Number((options.release ?? os.release()).split(".")[0]) < 24
  )
    throw new Error(
      "Parakeet Redux requires macOS 15 or later. Use Ultra on this Mac or update macOS.",
    );
  const root = fileURLToPath(new URL("../", import.meta.url));
  const runtimeDir = options.runtimeDir ?? process.env.CADENCE_RUNTIME_DIR;
  const dataDir =
    options.dataDir ??
    process.env.CADENCE_DATA_DIR ??
    defaultDataDirectory(platform);
  const args = [
    "--model",
    options.model,
    "--models-dir",
    path.join(dataDir, "models", "speech"),
  ];
  if (typeof mode === "string") args.push(`--${mode}`);
  else args.push(mode.audio);
  const resourceHelper =
    process.env.CADENCE_RESOURCE_DIR &&
    path.join(process.env.CADENCE_RESOURCE_DIR, "speech", "notethis-speech");
  if (runtime.backend === "coreml")
    return {
      command: runtimeDir
        ? path.join(runtimeDir, "bin", "notethis-speech")
        : resourceHelper && existsSync(resourceHelper)
          ? resourceHelper
          : path.join(root, "build", "speech", "notethis-speech"),
      args,
    };
  let python = options.pythonPath;
  if (
    !python ||
    python === ".venv/bin/python" ||
    python === ".venv/Scripts/python.exe"
  )
    python = runtimeDir
      ? path.join(
          runtimeDir,
          "python",
          platform === "win32" ? "python.exe" : "bin/python3.12",
        )
      : path.join(
          root,
          ".venv",
          platform === "win32" ? "Scripts/python.exe" : "bin/python",
        );
  const resource = process.env.CADENCE_RESOURCE_DIR ?? root;
  return {
    command: python,
    args: [path.join(resource, "scripts", "transcribe.py"), ...args],
  };
}
