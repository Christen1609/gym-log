// Records a short voice clip in the browser or the iPhone app's web view, and
// decides whether the mic button should show at all.

export const MAX_RECORDING_MS = 30_000;

const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];

/** The first audio format this device can record, or null. iPhone records mp4, Chrome webm. */
export function pickMimeType(isSupported: (type: string) => boolean): string | null {
  return PREFERRED_TYPES.find((t) => isSupported(t)) ?? null;
}

export type MicStatus = "ready" | "hidden" | "needs-consent" | "offline";

/** Whether the mic shows, and if it does, whether tapping it can record now. */
export function micStatus(i: {
  authed: boolean;
  aiConsent: "granted" | "denied" | null;
  online: boolean;
  recorderSupported: boolean;
  native: boolean;
  nativeMicReady: boolean;
  serverReady: boolean;
}): MicStatus {
  // An iPhone app build without the microphone permission line would be killed
  // by iOS on first use, so the mic stays hidden there until a build that has it.
  if (!i.authed || !i.serverReady || !i.recorderSupported || (i.native && !i.nativeMicReady)) return "hidden";
  if (i.aiConsent !== "granted") return "needs-consent";
  if (!i.online) return "offline";
  return "ready";
}

export function recorderSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    pickMimeType((t) => MediaRecorder.isTypeSupported(t)) !== null
  );
}

export interface Recording {
  /** Stops (if still recording) and resolves with the clip. Safe to call more than once. */
  stop(): Promise<Blob>;
  /** Stops and throws the audio away. */
  cancel(): void;
}

/**
 * Starts recording from the microphone. Stops on its own after maxMs and calls
 * onLimit, so the caller can collect the clip with stop(). Rejects if the mic
 * is blocked or unavailable.
 */
export async function startRecording(
  opts: { maxMs?: number; onLimit?: () => void; signal?: AbortSignal } = {}
): Promise<Recording> {
  const mimeType = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
  if (!mimeType) throw new Error("Recording isn't supported here");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach((t) => t.stop());
  // The caller may have gone (screen left, mic hidden) while the permission prompt was up.
  if (opts.signal?.aborted) {
    release();
    throw new DOMException("Recording cancelled", "AbortError");
  }
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType });
  } catch (err) {
    release();
    throw err;
  }
  const chunks: Blob[] = [];

  const done = new Promise<Blob>((resolve) => {
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      release();
      resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
    };
  });

  const timer = setTimeout(() => {
    if (recorder.state === "recording") recorder.stop();
    opts.onLimit?.();
  }, opts.maxMs ?? MAX_RECORDING_MS);

  recorder.start();

  return {
    stop() {
      clearTimeout(timer);
      if (recorder.state === "recording") recorder.stop();
      return done;
    },
    cancel() {
      clearTimeout(timer);
      chunks.length = 0;
      if (recorder.state === "recording") recorder.stop();
      release();
    },
  };
}
