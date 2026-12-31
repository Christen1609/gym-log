import { describe, expect, it } from "vitest";
import { checkClip, GROQ_URL, MAX_CLIP_BYTES, SpeechError, transcribe } from "@/lib/speech";

describe("checkClip", () => {
  it("rejects a missing clip", () => {
    expect(checkClip(null)).toMatchObject({ ok: false, status: 400 });
  });
  it("rejects an empty clip", () => {
    expect(checkClip({ type: "audio/webm", size: 0 })).toMatchObject({ ok: false, status: 400 });
  });
  it("accepts webm with a codecs suffix", () => {
    expect(checkClip({ type: "audio/webm;codecs=opus", size: 1000 })).toEqual({ ok: true });
  });
  it("accepts the iPhone's mp4 audio", () => {
    expect(checkClip({ type: "audio/mp4", size: 1000 })).toEqual({ ok: true });
  });
  it("rejects a clip over 2 MB", () => {
    expect(MAX_CLIP_BYTES).toBe(2 * 1024 * 1024);
    expect(checkClip({ type: "audio/mp4", size: MAX_CLIP_BYTES + 1 })).toMatchObject({ ok: false, status: 413 });
  });
  it("rejects anything that isn't audio", () => {
    expect(checkClip({ type: "video/mp4", size: 10 })).toMatchObject({ ok: false, status: 415 });
  });
});

describe("transcribe", () => {
  const clip = new Blob(["fake audio"], { type: "audio/webm" });

  it("sends the clip to Groq's Whisper with gym vocabulary and returns the trimmed words", async () => {
    let seenUrl = "";
    let seenAuth = "";
    let seenForm: FormData | null = null;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seenUrl = url;
      seenAuth = new Headers(init.headers).get("Authorization") ?? "";
      seenForm = init.body as FormData;
      return new Response(JSON.stringify({ text: "  bench eighty kilos  " }), { status: 200 });
    }) as unknown as typeof fetch;

    const text = await transcribe(clip, { apiKey: "k", vocab: ["Bench Press", "RPE"], fetchImpl });

    expect(text).toBe("bench eighty kilos");
    expect(seenUrl).toBe(GROQ_URL);
    expect(GROQ_URL).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(seenAuth).toBe("Bearer k");
    const form = seenForm as unknown as FormData;
    expect(form.get("model")).toBe("whisper-large-v3-turbo");
    expect(form.get("language")).toBe("en");
    expect(String(form.get("prompt"))).toContain("Bench Press");
    expect(String(form.get("prompt"))).toContain("RPE");
    expect(form.get("file")).toBeInstanceOf(Blob);
  });

  it("fails with 502 when the provider errors", async () => {
    const fetchImpl = (async () => new Response("boom", { status: 500 })) as unknown as typeof fetch;
    await expect(transcribe(clip, { apiKey: "k", vocab: [], fetchImpl })).rejects.toMatchObject({ status: 502 });
  });

  it("fails with 502 when the provider is too slow", async () => {
    const fetchImpl = ((_: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
    const err = await transcribe(clip, { apiKey: "k", vocab: [], fetchImpl, timeoutMs: 20 }).catch((e) => e);
    expect(err).toBeInstanceOf(SpeechError);
    expect(err.status).toBe(502);
  });
});
