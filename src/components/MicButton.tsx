"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/IconSprite";
import { isNativeApp } from "@/lib/native";
import { sendClip, VOICE_MESSAGES } from "@/lib/transcribeClient";
import type { GymLogState } from "@/lib/useGymLog";
import { micStatus, recorderSupported, startRecording, type Recording } from "@/lib/voiceRecorder";

const BLANK = "Didn't catch that — try again.";
const OFFLINE = "Voice needs signal — type instead.";
const BLOCKED = "Microphone is blocked — allow it in Settings, or type instead.";

// Client-only facts, read without a hydration mismatch (false on the server).
const noSubscribe = () => () => {};
const useClientFlag = (read: () => boolean) => useSyncExternalStore(noSubscribe, read, () => false);

/**
 * Tap to start, tap to stop (stops on its own at 30 s). The words go through
 * the same confirm panel or coach as typed text; nothing is saved from here.
 */
export function MicButton({ state }: { state: GymLogState }) {
  const canRecord = useClientFlag(recorderSupported);
  const native = useClientFlag(isNativeApp);
  const [phase, setPhase] = useState<"idle" | "recording" | "sending">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const recRef = useRef<Recording | null>(null);
  // finish() can run 30 s after it was created (auto-stop), so it reads the latest state.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const finishingRef = useRef(false);
  // Aborted when the screen goes away or the mic is hidden, including while
  // the permission prompt is still open (no Recording exists yet then).
  const abortRef = useRef<AbortController | null>(null);

  const status = micStatus({
    authed: state.authed === true,
    aiConsent: state.aiConsent,
    online: state.online,
    recorderSupported: canRecord,
    native,
    nativeMicReady: state.nativeMicReady,
    serverReady: state.voiceServerReady,
  });

  const cancelAll = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    recRef.current?.cancel();
    recRef.current = null;
  };

  // Leaving the screen mid-recording releases the microphone.
  useEffect(() => cancelAll, []);

  // Signed out or lost the speech service mid-recording: stop and discard.
  useEffect(() => {
    if (status === "hidden") cancelAll();
  }, [status]);
  const [prevStatus, setPrevStatus] = useState(status);
  if (status !== prevStatus) {
    setPrevStatus(status);
    if (status === "hidden") setPhase("idle");
  }

  useEffect(() => {
    if (phase !== "recording") return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(id);
  }, [message]);

  if (status === "hidden") return null;

  const finish = async () => {
    const rec = recRef.current;
    if (!rec || finishingRef.current) return;
    finishingRef.current = true;
    setPhase("sending");
    try {
      const blob = await rec.stop();
      recRef.current = null;
      const result = await sendClip(blob);
      if (!result.ok) setMessage(result.message);
      else if (stateRef.current.submitSpoken(result.text) === "blank") setMessage(BLANK);
    } finally {
      finishingRef.current = false;
      setPhase("idle");
    }
  };

  const start = async () => {
    if (status === "needs-consent") return setMessage(VOICE_MESSAGES.consent);
    if (status === "offline") return setMessage(OFFLINE);
    setMessage(null);
    setPhase("recording");
    setStartedAt(Date.now());
    setNow(Date.now());
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      recRef.current = await startRecording({ onLimit: () => void finish(), signal: controller.signal });
    } catch (err) {
      recRef.current = null;
      const name = err instanceof Error ? err.name : "";
      if (name === "AbortError") return; // the screen is gone; nothing to show
      setPhase("idle");
      setMessage(name === "NotAllowedError" || name === "SecurityError" ? BLOCKED : VOICE_MESSAGES.unavailable);
    }
  };

  const onTap = () => {
    if (phase === "idle") void start();
    else if (phase === "recording" && recRef.current) void finish();
  };

  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const label = phase === "recording" ? `Stop recording (${seconds}s)` : phase === "sending" ? "Writing down what you said" : "Speak a set";

  return (
    <div style={{ position: "relative", flex: "none" }}>
      {message && (
        <div
          role="status"
          style={{
            position: "absolute",
            bottom: 54,
            right: 0,
            width: 220,
            padding: "8px 11px",
            borderRadius: 12,
            background: "var(--color-surface)",
            border: "1px solid var(--color-divider)",
            fontSize: 12.5,
            lineHeight: 1.35,
            zIndex: 5,
          }}
        >
          {message}
        </div>
      )}
      <button
        className={`btn ${phase === "recording" ? "btn-primary av-pulse" : "btn-secondary"} btn-icon`}
        onClick={onTap}
        disabled={phase === "sending"}
        aria-label={label}
        aria-pressed={phase === "recording"}
        style={{ width: 46, height: 46, opacity: phase === "sending" ? 0.6 : 1 }}
      >
        {phase === "recording" ? (
          <span className="num" style={{ fontSize: 13, fontWeight: 600 }}>
            {seconds}s
          </span>
        ) : (
          <Icon name="mic" size={19} />
        )}
      </button>
    </div>
  );
}
