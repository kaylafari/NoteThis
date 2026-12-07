import type {
  Meeting,
  Settings,
  SettingsUpdate,
  ProviderCatalog,
  ProviderModels,
  Health,
  OAuthState,
  ChatMessage,
} from "../shared/types";

export async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("X-Meeting-App", "1");
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  const response = await fetch(`/api${path}`, { ...options, headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      body.error || body.message || `Request failed (${response.status})`,
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}
export interface LocalSetupStatus {
  state: "idle" | "running" | "ready" | "error";
  stage: string;
  message: string;
}
export interface SpeechRuntimeInfo {
  backend: "coreml" | "photon";
  platform: string;
  arch: string;
  models: {
    id: "ultra" | "redux";
    name: string;
    downloadMb: number;
    totalMb: number;
    description: string;
    supported?: boolean;
    unavailableReason?: string;
  }[];
  diarizationMb: number;
  description: string;
}
export const api = {
  speechRuntime: () => request<SpeechRuntimeInfo>("/speech-runtime"),
  onboarding: () => request<{ completed: boolean }>("/onboarding"),
  completeOnboarding: () =>
    request<{ completed: boolean }>("/onboarding", { method: "POST" }),
  localSetup: () => request<LocalSetupStatus>("/local-setup"),
  prepareLocal: () =>
    request<LocalSetupStatus>("/local-setup", { method: "POST" }),
  meetings: () => request<Meeting[]>("/meetings"),
  meeting: (id: string) => request<Meeting>(`/meetings/${id}`),
  upload: (file: File, title: string) => {
    const body = new FormData();
    body.append("audio", file);
    body.append("title", title);
    return request<Meeting>("/meetings", { method: "POST", body });
  },
  rename: (id: string, title: string) =>
    request<Meeting>(`/meetings/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  remove: (id: string) =>
    request<void>(`/meetings/${id}`, { method: "DELETE" }),
  transcribe: (id: string) =>
    request<Meeting>(`/meetings/${id}/transcribe`, { method: "POST" }),
  summarize: (id: string) =>
    request<Meeting>(`/meetings/${id}/summarize`, { method: "POST" }),
  chat: (id: string, message: string) =>
    request<ChatMessage>(`/meetings/${id}/chat`, {
      method: "POST",
      body: JSON.stringify({ message }),
    }),
  providers: () => request<ProviderCatalog>("/providers"),
  providerModels: (
    provider: string,
    options: {
      kind: "llm" | "stt";
      baseUrl?: string;
      ollamaUrl?: string;
      force?: boolean;
    },
  ) =>
    request<ProviderModels>(
      `/providers/${encodeURIComponent(provider)}/models`,
      { method: "POST", body: JSON.stringify(options) },
    ),
  settings: () => request<Settings>("/settings"),
  saveSettings: (data: SettingsUpdate) =>
    request<Settings>("/settings", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  health: () => request<Health>("/health"),
  demo: () => request<Meeting>("/demo", { method: "POST" }),
  oauth: (provider: string) =>
    request<OAuthState>(`/oauth/${encodeURIComponent(provider)}/start`, {
      method: "POST",
    }),
  disconnectOAuth: (provider: string) =>
    request<{ ok: boolean }>(`/oauth/${encodeURIComponent(provider)}`, {
      method: "DELETE",
    }),
  cancelOAuth: (id: string) =>
    request<{ ok: boolean }>(`/oauth/session/${id}`, { method: "DELETE" }),
  oauthSession: (id: string) => request<OAuthState>(`/oauth/session/${id}`),
  oauthInput: (id: string, text: string) =>
    request<OAuthState>(`/oauth/session/${id}/input`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
};
