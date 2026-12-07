import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { speechCommand, speechRuntimeInfo } from "../server/speech-runtime.js";
import { Store } from "../server/storage.js";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});
describe("local speech selection", () => {
  it("uses Core ML only on supported Apple Silicon hosts", () => {
    expect(speechRuntimeInfo("darwin", "arm64", "24.1").backend).toBe("coreml");
    for (const [platform, arch, release] of [
      ["win32", "x64", "10"],
      ["linux", "arm64", "6"],
      ["darwin", "x64", "24"],
      ["darwin", "arm64", "22"],
    ] as const)
      expect(speechRuntimeInfo(platform, arch, release).backend).toBe("photon");
  });
  it("reports platform-specific model totals and Redux OS requirements", () => {
    const mac = speechRuntimeInfo("darwin", "arm64", "23.6");
    expect(mac.models.map((model) => model.totalMb)).toEqual([820, 410]);
    expect(mac.models[1].supported).toBe(false);
    expect(() =>
      speechCommand(
        { model: "redux", platform: "darwin", arch: "arm64", release: "23.6" },
        "prepare",
      ),
    ).toThrow("macOS 15");
    expect(speechRuntimeInfo("win32", "x64", "10").models[0].downloadMb).toBe(
      1256,
    );
  });
  it("uses a private cache and passes spaced paths as arguments", () => {
    const invocation = speechCommand(
      {
        model: "ultra",
        platform: "darwin",
        arch: "arm64",
        release: "24",
        runtimeDir: "/App With Spaces/runtime",
        dataDir: "/Private Profile",
      },
      { audio: "/Audio Files/call.wav" },
    );
    expect(invocation.command).toBe(
      "/App With Spaces/runtime/bin/notethis-speech",
    );
    expect(invocation.args).toEqual([
      "--model",
      "ultra",
      "--models-dir",
      "/Private Profile/models/speech",
      "/Audio Files/call.wav",
    ]);
  });
  it("selects Windows Python and rejects arbitrary model identifiers", () => {
    const invocation = speechCommand(
      {
        model: "redux",
        platform: "win32",
        arch: "x64",
        dataDir: "/fixture",
        runtimeDir: "/runtime",
      },
      "check",
    );
    expect(invocation.command).toBe("/runtime/python/python.exe");
    expect(invocation.args).toContain("--check");
    expect(() => speechCommand({ model: "../../other" }, "prepare")).toThrow(
      "Ultra or Redux",
    );
  });
  it("migrates retired speech choices without changing the LLM, then persists Redux", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "speech-migration-"));
    folders.push(dir);
    await writeFile(
      path.join(dir, "settings.json"),
      JSON.stringify({
        stt: { provider: "openai", model: "whisper-1", language: "en" },
        llm: {
          provider: "custom",
          model: "my-model",
          baseUrl: "http://localhost:1234/v1",
        },
      }),
    );
    const store = new Store(dir);
    await store.init();
    expect((await store.getSettings()).stt).toEqual({
      provider: "local",
      model: "ultra",
      language: "",
    });
    expect((await store.getSettings()).llm.model).toBe("my-model");
    await store.updateSettings({
      stt: { provider: "local", model: "redux", language: "" },
    });
    const reopened = new Store(dir);
    await reopened.init();
    expect((await reopened.getSettings()).stt.model).toBe("redux");
    await expect(
      store.updateSettings({
        stt: { provider: "local", model: "base", language: "" },
      }),
    ).rejects.toThrow("Ultra or Redux");
  });
});
