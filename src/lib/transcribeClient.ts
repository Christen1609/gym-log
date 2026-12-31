// The browser's side of /api/transcribe: send a clip, get words back, or a
// plain sentence saying why not. Never throws.

export const VOICE_MESSAGES = {
  limit: "Voice limit reached for today — type instead.",
  notSetUp: "Voice isn't set up yet — type instead.",
  signIn: "Sign in to use voice.",
  consent: "Turn on AI in Settings to use voice.",
  unavailable: "Voice is unavailable right now — type instead.",
} as const;

const BY_STATUS: Record<number, string> = {
  429: VOICE_MESSAGES.limit,
  503: VOICE_MESSAGES.notSetUp,
  401: VOICE_MESSAGES.signIn,
  403: VOICE_MESSAGES.consent,
};

export type TranscribeResult = { ok: true; text: string } | { ok: false; message: string };

export async function sendClip(blob: Blob, fetchImpl: typeof fetch = fetch): Promise<TranscribeResult> {
  try {
    const form = new FormData();
    form.append("ai", "true");
    form.append("audio", blob, "clip");
    const res = await fetchImpl("/api/transcribe", { method: "POST", body: form });
    if (!res.ok) return { ok: false, message: BY_STATUS[res.status] ?? VOICE_MESSAGES.unavailable };
    const data = (await res.json()) as { text?: unknown };
    return { ok: true, text: typeof data.text === "string" ? data.text.trim() : "" };
  } catch {
    return { ok: false, message: VOICE_MESSAGES.unavailable };
  }
}

/** Whether the server has a speech service configured. False on any failure. */
export async function voiceServerReady(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl("/api/transcribe", { method: "GET" });
    if (!res.ok) return false;
    const data = (await res.json()) as { ready?: unknown };
    return data.ready === true;
  } catch {
    return false;
  }
}
