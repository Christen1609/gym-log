import { describe, expect, it } from "vitest";
import { micStatus, pickMimeType } from "@/lib/voiceRecorder";
import { sendClip, VOICE_MESSAGES, voiceServerReady } from "@/lib/transcribeClient";

describe("pickMimeType", () => {
  it("prefers webm with opus when supported", () => {
    expect(pickMimeType(() => true)).toBe("audio/webm;codecs=opus");
  });
  it("falls back to mp4 on iPhone", () => {
    expect(pickMimeType((t) => t === "audio/mp4")).toBe("audio/mp4");
  });
  it("returns null when nothing is supported", () => {
    expect(pickMimeType(() => false)).toBeNull();
  });
});

describe("micStatus", () => {
  const ready = { authed: true, aiConsent: "granted" as const, online: true, recorderSupported: true, native: false, nativeMicReady: false, serverReady: true };

  it("is ready for a signed-in web user who allowed AI", () => {
    expect(micStatus(ready)).toBe("ready");
  });
  it("hides when signed out", () => {
    expect(micStatus({ ...ready, authed: false })).toBe("hidden");
  });
  it("hides when the server has no speech key", () => {
    expect(micStatus({ ...ready, serverReady: false })).toBe("hidden");
  });
  it("hides when the browser can't record", () => {
    expect(micStatus({ ...ready, recorderSupported: false })).toBe("hidden");
  });
  it("hides in an iPhone app build without the microphone permission", () => {
    expect(micStatus({ ...ready, native: true, nativeMicReady: false })).toBe("hidden");
  });
  it("shows in an iPhone app build that has the microphone permission", () => {
    expect(micStatus({ ...ready, native: true, nativeMicReady: true })).toBe("ready");
  });
  it("asks for AI consent when it wasn't given", () => {
    expect(micStatus({ ...ready, aiConsent: null })).toBe("needs-consent");
    expect(micStatus({ ...ready, aiConsent: "denied" })).toBe("needs-consent");
  });
  it("says offline without signal", () => {
    expect(micStatus({ ...ready, online: false })).toBe("offline");
  });
});

describe("sendClip", () => {
  const clip = new Blob(["a"], { type: "audio/webm" });
  const respond = (status: number, body: unknown = {}) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("posts the clip with consent and returns the trimmed words", async () => {
    let url = "";
    let form: FormData | null = null;
    const fetchImpl = (async (u: string, init: RequestInit) => {
      url = u;
      form = init.body as FormData;
      return new Response(JSON.stringify({ text: " hi " }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await sendClip(clip, fetchImpl)).toEqual({ ok: true, text: "hi" });
    expect(url).toBe("/api/transcribe");
    expect((form as unknown as FormData).get("ai")).toBe("true");
    expect((form as unknown as FormData).get("audio")).toBeInstanceOf(Blob);
  });

  it.each([
    [429, "Voice limit reached for today — type instead."],
    [503, "Voice isn't set up yet — type instead."],
    [401, "Sign in to use voice."],
    [403, "Turn on AI in Settings to use voice."],
    [502, "Voice is unavailable right now — type instead."],
  ])("explains a %i plainly", async (status, message) => {
    expect(await sendClip(clip, respond(status))).toEqual({ ok: false, message });
  });

  it("explains a network failure plainly instead of throwing", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await sendClip(clip, fetchImpl)).toEqual({ ok: false, message: VOICE_MESSAGES.unavailable });
  });
});

describe("voiceServerReady", () => {
  it("is true when the server says ready", async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ ready: true }))) as unknown as typeof fetch;
    expect(await voiceServerReady(fetchImpl)).toBe(true);
  });
  it("is false when the request fails", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    expect(await voiceServerReady(fetchImpl)).toBe(false);
  });
});

describe("nativeMicReady", () => {
  it("is false outside the iPhone app", async () => {
    const { nativeMicReady } = await import("@/lib/nativeBridge");
    expect(await nativeMicReady()).toBe(false);
  });
});

describe("startRecording releases the microphone", () => {
  const fakeStream = () => {
    const track = { stopped: false, stop() { this.stopped = true; } };
    return { track, stream: { getTracks: () => [track] } };
  };

  it("when the caller gave up while the permission prompt was open", async () => {
    const { track, stream } = fakeStream();
    const { vi } = await import("vitest");
    const controller = new AbortController();
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: async () => {
          controller.abort();
          return stream;
        },
      },
    });
    vi.stubGlobal("MediaRecorder", Object.assign(function () {}, { isTypeSupported: () => true }));
    const { startRecording } = await import("@/lib/voiceRecorder");
    await expect(startRecording({ signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(track.stopped).toBe(true);
    vi.unstubAllGlobals();
  });

  it("when the recorder can't be created", async () => {
    const { track, stream } = fakeStream();
    const { vi } = await import("vitest");
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => stream } });
    vi.stubGlobal(
      "MediaRecorder",
      Object.assign(
        function () {
          throw new Error("no recorder");
        },
        { isTypeSupported: () => true }
      )
    );
    const { startRecording } = await import("@/lib/voiceRecorder");
    await expect(startRecording()).rejects.toThrow("no recorder");
    expect(track.stopped).toBe(true);
    vi.unstubAllGlobals();
  });
});
