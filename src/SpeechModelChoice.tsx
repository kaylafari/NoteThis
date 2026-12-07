import { useEffect, useState } from "react";
import { api, type SpeechRuntimeInfo } from "./api";

/** Sizes come from the server's actual runtime, never browser OS sniffing. */
export function SpeechModelChoice({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (model: "ultra" | "redux") => void;
  disabled?: boolean;
}) {
  const [runtime, setRuntime] = useState<SpeechRuntimeInfo | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let canceled = false;
    setError("");
    api
      .speechRuntime()
      .then((info) => {
        if (!canceled) setRuntime(info);
      })
      .catch(() => {
        if (!canceled)
          setError("Couldn’t check model sizes for this computer.");
      });
    return () => {
      canceled = true;
    };
  }, [attempt]);
  const model = runtime?.models.find((item) => item.id === value);
  return (
    <div className="speech-model-choice">
      <label className="field">
        Transcription model
        <select
          aria-label="Speech model"
          value={value}
          disabled={disabled || !runtime}
          onChange={(event) =>
            onChange(event.target.value as "ultra" | "redux")
          }
        >
          {(["ultra", "redux"] as const).map((id) => {
            const info = runtime?.models.find((item) => item.id === id);
            return (
              <option key={id} value={id} disabled={info?.supported === false}>
                {id === "ultra"
                  ? "Ultra — better accuracy (default)"
                  : "Redux — less storage, lower accuracy"}
                {info ? ` · about ${info.downloadMb.toLocaleString()} MB` : ""}
                {info?.supported === false
                  ? " · unavailable on this computer"
                  : ""}
              </option>
            );
          })}
        </select>
      </label>
      <p className="provider-description">
        Both options run locally and include Nemotron 3 speaker labeling for up
        to eight speakers. You can change your choice later.
      </p>
      {runtime ? (
        <>
          <p className="provider-description">{runtime.description}</p>
          {runtime.models
            .filter((item) => item.supported === false)
            .map((item) => (
              <p className="provider-description" key={item.id}>
                {item.name}:{" "}
                {item.unavailableReason || "Unavailable on this computer."}
              </p>
            ))}
          {model && (
            <p className="provider-description">
              About {model.totalMb.toLocaleString()} MB for {model.name} and
              Nemotron 3 combined. Model files only; the app and runtime need
              additional space. Local meeting notes also use a separate model.
            </p>
          )}
        </>
      ) : error ? (
        <p role="alert" className="field-error">
          {error}{" "}
          <button
            type="button"
            className="inline-link"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Retry size check
          </button>
        </p>
      ) : (
        <p role="status">Checking model sizes for this computer…</p>
      )}
    </div>
  );
}
