import { getModels, type KnownProvider } from "@mariozechner/pi-ai";
import type { Settings } from "../shared/types.js";
import { discoverProviderModels } from "./model-discovery.js";

export const DEFAULT_INPUT_BYTES = 10_000;
// Reserve reply tokens and framing overhead, then conservatively allow at
// most one byte per remaining token. Never infer capacity from the model name.
export async function meetingInputBudget(
  settings: Settings,
  getKey: (provider: string) => Promise<string | undefined>,
  transcriptBytes: number,
) {
  const { provider, model } = settings.llm;
  if (provider === "ollama" || transcriptBytes <= 5_000)
    return DEFAULT_INPUT_BYTES;
  let window: number | undefined;
  try {
    const catalog = await discoverProviderModels(
      provider,
      "llm",
      settings,
      getKey,
    );
    if (
      ["account", "local"].includes(catalog.source) &&
      catalog.models.includes(model)
    )
      window = catalog.capabilities?.[model]?.contextWindow;
  } catch {
    /* A provider may allow generation without listing models. */
  }
  if (!window && provider !== "custom" && provider !== "openai-codex")
    window = getModels(provider as KnownProvider)?.find(
      (item) => item.id === model,
    )?.contextWindow;
  if (!window || !Number.isSafeInteger(window) || window < 8192)
    return DEFAULT_INPUT_BYTES;
  return Math.min(512_000, Math.max(4_096, Math.floor(window * 0.9) - 4096));
}
