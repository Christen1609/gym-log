// The one place that knows which speech-to-text service writes clips down.
// Today: Whisper large-v3-turbo (an open Hugging Face model) hosted by Groq,
// billed per second of audio. Swapping to Hugging Face Inference Providers or
// a self-hosted Whisper means changing only this file. Clips are forwarded,
// never stored.

export const GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
export const SPEECH_MODEL = "whisper-large-v3-turbo";
export const MAX_CLIP_BYTES = 2 * 1024 * 1024;

const AUDIO_TYPES = ["audio/webm", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav", "audio/x-m4a"];

export class SpeechError extends Error {
  status = 502 as const;
}

export type ClipCheck = { ok: true } | { ok: false; status: 400 | 413 | 415; error: string };

/** Size and type checks before a clip is sent anywhere. */
export function checkClip(file: { type: string; size: number } | null): ClipCheck {
  if (!file || file.size === 0) return { ok: false, status: 400, error: "No audio" };
  const base = file.type.split(";")[0].trim().toLowerCase();
  if (!AUDIO_TYPES.includes(base)) return { ok: false, status: 415, error: "Unsupported audio type" };
  if (file.size > MAX_CLIP_BYTES) return { ok: false, status: 413, error: "Clip too long" };
  return { ok: true };
}

const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav",
};

/** The words in a clip. Throws SpeechError (502) when the service fails or takes too long. */
export async function transcribe(
  audio: Blob,
  opts: { apiKey: string; vocab: string[]; fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<string> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const form = new FormData();
  // Whisper picks the decoder from the file name's extension.
  const ext = EXTENSIONS[audio.type.split(";")[0].trim().toLowerCase()] ?? "webm";
  form.append("file", audio, `clip.${ext}`);
  form.append("model", SPEECH_MODEL);
  form.append("language", "en");
  form.append("response_format", "json");
  // A short prompt of likely words steers Whisper toward gym vocabulary.
  form.append("prompt", `Workout log: ${opts.vocab.join(", ")}.`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15000);
  try {
    const res = await fetchImpl(GROQ_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.apiKey}` },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) throw new SpeechError(`Speech service returned ${res.status}`);
    const data = (await res.json()) as { text?: unknown };
    return typeof data.text === "string" ? data.text.trim() : "";
  } catch (err) {
    if (err instanceof SpeechError) throw err;
    throw new SpeechError(err instanceof Error ? err.message : "Speech service failed");
  } finally {
    clearTimeout(timer);
  }
}
