import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const auth = { user: null as null | { id: string } };
const usage = { count: 1 };

vi.mock("@/lib/supabaseServer", () => ({
  supabaseFromRequest: () => ({
    client: {
      auth: { getUser: async () => ({ data: { user: auth.user } }) },
      rpc: async () => ({ data: usage.count, error: null }),
    },
    pending: [],
  }),
}));

const { GET, POST } = await import("@/app/api/transcribe/route");

function clipRequest(fields: { ai?: string; audio?: Blob | null }) {
  const form = new FormData();
  if (fields.ai !== undefined) form.append("ai", fields.ai);
  if (fields.audio) form.append("audio", fields.audio, "clip.webm");
  return new NextRequest("http://localhost/api/transcribe", { method: "POST", body: form });
}

const clip = () => new Blob(["fake audio"], { type: "audio/webm" });

beforeEach(() => {
  auth.user = { id: "u1" };
  usage.count = 1;
  vi.stubEnv("GROQ_API_KEY", "test-key");
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ text: " bench eighty kilos " }), { status: 200 }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/transcribe", () => {
  it("says voice is ready when the speech key is set", async () => {
    expect(await (await GET()).json()).toEqual({ ready: true });
  });
  it("says voice isn't ready without the speech key", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    expect(await (await GET()).json()).toEqual({ ready: false });
  });
});

describe("POST /api/transcribe", () => {
  it("returns the words for a signed-in lifter who allowed AI", async () => {
    const res = await POST(clipRequest({ ai: "true", audio: clip() }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "bench eighty kilos" });
  });

  it("refuses without AI consent and sends nothing to the speech service", async () => {
    let called = false;
    vi.stubGlobal("fetch", async () => {
      called = true;
      return new Response("{}");
    });
    const res = await POST(clipRequest({ audio: clip() }));
    expect(res.status).toBe(403);
    expect(called).toBe(false);
  });

  it("refuses when not signed in", async () => {
    auth.user = null;
    expect((await POST(clipRequest({ ai: "true", audio: clip() }))).status).toBe(401);
  });

  it("answers 503 when the speech key isn't set", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    expect((await POST(clipRequest({ ai: "true", audio: clip() }))).status).toBe(503);
  });

  it("rejects a request with no audio", async () => {
    expect((await POST(clipRequest({ ai: "true" }))).status).toBe(400);
  });

  it("answers 429 once today's cap is passed", async () => {
    usage.count = 101;
    const res = await POST(clipRequest({ ai: "true", audio: clip() }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "limit" });
  });

  it("answers 502 when the speech service fails", async () => {
    vi.stubGlobal("fetch", async () => new Response("boom", { status: 500 }));
    expect((await POST(clipRequest({ ai: "true", audio: clip() }))).status).toBe(502);
  });
});
