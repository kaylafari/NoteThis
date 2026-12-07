export const SPEECH_MODELS = ["ultra", "redux"] as const;
export type SpeechModel = (typeof SPEECH_MODELS)[number];
export function isSpeechModel(value: unknown): value is SpeechModel {
  return value === "ultra" || value === "redux";
}
