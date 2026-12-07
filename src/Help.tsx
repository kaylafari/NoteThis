import { useEffect, useRef, useState } from "react";
import { Check, Download, LoaderCircle } from "lucide-react";
import { api, type LocalSetupStatus } from "./api";

/** The backend owns progress, so reopening settings reconnects to a running job. */
export function LocalPreparation({
  onReady,
  beforePrepare,
  onRunningChange,
}: {
  onRunningChange?: (running: boolean) => void;
  beforePrepare?: () => void | Promise<void>;
  onReady?: () => void | Promise<void>;
}) {
  const [status, setStatus] = useState<LocalSetupStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retryPreparation, setRetryPreparation] = useState(false);
  const active = useRef(true);
  const requestId = useRef(0);
  const readyCallback = useRef(onReady);
  readyCallback.current = onReady;
  const previous = useRef<string | null>(null);

  function apply(value: LocalSetupStatus) {
    if (
      !value ||
      !["idle", "running", "ready", "error"].includes(value.state) ||
      typeof value.message !== "string"
    )
      throw new Error(
        "Local preparation status is unavailable. Try checking again.",
      );
    setStatus(value);
    setError("");
    if (value.state === "ready" && previous.current !== "ready")
      void Promise.resolve()
        .then(() => readyCallback.current?.())
        .catch(() => {});
    previous.current = value.state;
  }
  async function check() {
    const id = ++requestId.current;
    setBusy(true);
    setRetryPreparation(false);
    try {
      const value = await api.localSetup();
      if (active.current && id === requestId.current) apply(value);
    } catch (cause) {
      if (active.current && id === requestId.current)
        setError((cause as Error).message);
    } finally {
      if (active.current && id === requestId.current) setBusy(false);
    }
  }
  useEffect(() => {
    active.current = true;
    void check();
    return () => {
      active.current = false;
      requestId.current++;
    };
  }, []);
  useEffect(() => {
    if (status?.state !== "running" || error) return;
    let canceled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const id = ++requestId.current;
      try {
        const value = await api.localSetup();
        if (canceled || !active.current || id !== requestId.current) return;
        apply(value);
        if (value.state === "running") timer = setTimeout(poll, 1500);
      } catch (cause) {
        if (!canceled && active.current && id === requestId.current)
          setError((cause as Error).message);
      }
    }
    timer = setTimeout(poll, 1500);
    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [status?.state, error]);
  async function prepare() {
    if (busy || status?.state === "running") return;
    const id = ++requestId.current;
    setBusy(true);
    setError("");
    setRetryPreparation(true);
    try {
      await beforePrepare?.();
      const value = await api.prepareLocal();
      if (active.current && id === requestId.current) apply(value);
    } catch (cause) {
      if (active.current && id === requestId.current)
        setError((cause as Error).message);
    } finally {
      if (active.current && id === requestId.current) setBusy(false);
    }
  }
  const running = status?.state === "running";
  useEffect(() => {
    onRunningChange?.(busy || running);
  }, [busy, running, onRunningChange]);
  const label = error
    ? retryPreparation
      ? "Retry preparation"
      : "Check status"
    : running
      ? "Preparing local AI…"
      : status?.state === "ready"
        ? "Verify & repair local AI"
        : status?.state === "error"
          ? "Retry preparation"
          : "Prepare local AI";
  return (
    <section className="local-preparation" aria-label="Prepare local AI">
      <div>
        <h4>Get your local AI ready</h4>
        <p>
          The desktop installer includes the runtime tools. Prepare local AI
          downloads the required model files; allow a few minutes, an internet
          connection, and free disk space. Your recordings are not uploaded
          during preparation.
        </p>
      </div>
      <button
        type="button"
        className="button primary"
        disabled={busy || (running && !error) || (!status && !error)}
        onClick={() => void (error && !retryPreparation ? check() : prepare())}
      >
        {busy || (running && !error) ? (
          <LoaderCircle size={15} className="spin" />
        ) : status?.state === "ready" ? (
          <Check size={15} />
        ) : (
          <Download size={15} />
        )}
        {label}
      </button>
      {status && (
        <p
          className="local-preparation-status"
          role="status"
          data-state={status.state}
        >
          {status.message ||
            (running
              ? "Preparing your local models…"
              : status.state === "ready"
                ? "Local AI is ready."
                : "Ready when you are.")}
        </p>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {status?.state === "error" && !error && (
        <p className="local-preparation-hint">
          Your recordings and settings are unchanged. You can retry preparation
          when the issue is resolved.
        </p>
      )}
    </section>
  );
}

export function HelpContent({
  onLocalReady,
  onOpenModels,
  beforePrepare,
  onPreparationRunningChange,
}: {
  onPreparationRunningChange?: (running: boolean) => void;
  beforePrepare?: () => void | Promise<void>;
  onLocalReady?: () => void | Promise<void>;
  onOpenModels?: () => void | Promise<void>;
}) {
  return (
    <div className="help-content">
      <p className="help-intro">
        Keep the conversation. Find the important parts later.
      </p>
      <section className="help-account">
        <h3>Connect your own ChatGPT account</h3>
        <p>
          For meeting summaries and questions, a suggested setup is{" "}
          <strong>ChatGPT Plus/Pro (Codex Subscription)</strong> with{" "}
          <strong>gpt-6.1-sol</strong>, if that model appears in your connected
          account’s current list. Otherwise choose a model your account offers.
          You sign in to your own account; NoteThis does not provide a shared
          subscription.
        </p>
        <ol>
          <li>
            Open <strong>Settings → AI models → Meeting intelligence</strong>.
            Under <strong>Provider</strong>, choose{" "}
            <strong>ChatGPT Plus/Pro (Codex Subscription)</strong>.
          </li>
          <li>
            Click <strong>Sign in</strong>, then{" "}
            <strong>Open secure sign-in</strong>. Finish signing in in your
            browser, then return to NoteThis. If you are already connected, you
            can skip this step; <strong>Reconnect</strong> starts a new sign-in
            when needed.
          </li>
          <li>
            Click <strong>Refresh models</strong> beside the model list, choose
            an available model, then click <strong>Save preferences</strong>.
          </li>
          <li>
            For questions that need current information, consider turning on{" "}
            <strong>Allow web search</strong> only when the selected model
            supports it. Read and agree to the on-screen disclosure first: your
            question and relevant transcript excerpts go to that provider and
            may be used for web queries. Save your preference afterward.
          </li>
        </ol>
        <p>
          Connecting ChatGPT is for meeting intelligence. Speech transcription
          is configured separately; this connection does not include a cloud
          speech-to-text service.
        </p>
        {onOpenModels && (
          <button
            type="button"
            className="button secondary"
            onClick={() => void onOpenModels()}
          >
            Open AI models
          </button>
        )}
      </section>
      <section className="help-account">
        <h3>Connect Claude with your own API key</h3>
        <p>
          Use Claude for meeting summaries and questions through an Anthropic
          API key. API usage is billed separately from your Claude subscription;
          a Claude Pro or Max subscription does not include API credits.
        </p>
        <ol>
          <li>
            Sign in to <strong>Claude Console</strong> at{" "}
            <a
              href="https://platform.claude.com/settings/keys"
              target="_blank"
              rel="noopener noreferrer"
            >
              platform.claude.com/settings/keys
            </a>
            . Set up API billing if needed, then create and copy an API key.
            Keep this key private.
          </li>
          <li>
            In NoteThis, open{" "}
            <strong>Settings → AI models → Meeting intelligence</strong>. Under{" "}
            <strong>Provider</strong>, choose the <strong>Anthropic</strong>{" "}
            option. It may be labeled{" "}
            <strong>Anthropic (Claude Pro/Max)</strong>; for this setup, use an
            API key rather than the browser sign-in option.
          </li>
          <li>
            Scroll to <strong>Provider API keys</strong>, paste your key into
            the Anthropic field, and click <strong>Save key</strong>. Wait for{" "}
            <strong>Key configured</strong> to appear.
          </li>
          <li>
            Return to the model list, click <strong>Refresh models</strong>,
            choose an available Claude model, then click{" "}
            <strong>Save preferences</strong>.
          </li>
        </ol>
        <p>
          Claude receives transcript text to produce your notes and answers.
          Speech transcription is configured separately. You can return to
          Provider API keys to replace or remove your saved key.
        </p>
        {onOpenModels && (
          <button
            type="button"
            className="button secondary"
            onClick={() => void onOpenModels()}
          >
            Open AI models
          </button>
        )}
      </section>
      <div className="help-steps">
        <section>
          <span className="help-step-number">01</span>
          <h3>Record a call or upload audio</h3>
          <p>
            Choose <strong>Record meeting</strong> to capture your microphone,
            the sound playing on your computer, or both. Choose{" "}
            <strong>Import audio</strong> for a recording you already have. Make
            sure everyone knows the call is being recorded.
          </p>
        </section>
        <section>
          <span className="help-step-number">02</span>
          <h3>Save, then let the notes arrive</h3>
          <p>
            After you stop and save a recording—or finish an upload—NoteThis
            starts transcription. The transcript and meeting notes appear when
            processing finishes. Your audio stays available if processing needs
            a retry.
          </p>
        </section>
        <section>
          <span className="help-step-number">03</span>
          <h3>Listen and jump to a moment</h3>
          <p>
            Play the audio to follow the highlighted words, karaoke style. Click
            a word or timestamp in the transcript to jump to that moment. Use
            transcript search to find a name, topic, or decision.
          </p>
        </section>
        <section>
          <span className="help-step-number">04</span>
          <h3>Turn a meeting into next steps</h3>
          <p>
            Open <strong>Overview</strong> for the summary and transcript, and{" "}
            <strong>Notes</strong> for detailed topic notes. Notes support
            Markdown, tables, code, and equations. Rich summaries can include
            LaTeX formulas, tables, and charts; you can view their source or
            export them. Use <strong>Ask this meeting</strong> to ask about the
            call, then follow its timestamp citations back to the recording.
          </p>
        </section>
      </div>
      <section className="help-note">
        <h3>Choose where your meeting is processed</h3>
        <p>
          Ultra and Redux transcribe on your computer, with Nemotron 3 adding
          speaker labels. Ultra uses more storage for better accuracy; Redux
          uses less storage with lower accuracy. Change your choice in
          <strong> Settings → AI models</strong>, save it, then prepare the new
          model in Local setup. Speaker labels identify voices within a
          recording, not people’s real names.
        </p>
        <p>
          Meeting intelligence can run locally or use a cloud language provider.
          Add its API key or use browser sign-in where available. Cloud language
          models receive transcript text. Availability depends on your account.
        </p>
        <p>
          Optional web search and summary diagrams have separate settings and
          explain what is sent. They are off until you enable them for a
          supported provider.
        </p>
      </section>
      <section className="help-note">
        <h3>When macOS asks for permission</h3>
        <p>
          NoteThis requests access when you start recording. Allow{" "}
          <strong>Microphone</strong> for your voice and{" "}
          <strong>Screen & System Audio Recording</strong> (called Screen
          Recording on some macOS versions) for call audio. If access was
          denied, open <strong>System Settings → Privacy & Security</strong>,
          enable NoteThis under the permission named in the error, then reopen
          the app if macOS asks you to.
        </p>
        <p>
          In a browser, choose a sharing source with audio and enable the
          audio-sharing checkbox when it is offered. The microphone and
          system-audio meters help you check that both sides of a call are being
          captured.
        </p>
      </section>
      <section className="help-note">
        <h3>Resume after sleep or a disconnected device</h3>
        <p>
          NoteThis keeps captured audio and pauses when a source is interrupted.
          Click <strong>Resume</strong> to reconnect. Automatic resume is on by
          default in the recording dialog; turn it off there if you prefer. A
          deliberate Pause stays paused. System audio may require another
          sharing approval after wake, so click Resume when prompted.
        </p>
        <p>
          Audio during sleep cannot be captured. Keep the recording window open
          until you save. If the audio engine has stopped permanently, choose
          <strong> Finish recording</strong> to save captured audio, then start
          a new recording.
        </p>
      </section>
      <LocalPreparation
        onReady={onLocalReady}
        beforePrepare={beforePrepare}
        onRunningChange={onPreparationRunningChange}
      />
      <p className="help-footnote">
        You can return to this guide anytime in Settings → Help & tips. Larger
        models take longer to download and load on first use.
      </p>
    </div>
  );
}
