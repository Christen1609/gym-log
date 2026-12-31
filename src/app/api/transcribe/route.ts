import { NextRequest, NextResponse } from "next/server";
import { ALIAS } from "@/lib/gymlog";
import { checkClip, SpeechError, transcribe } from "@/lib/speech";
import { supabaseFromRequest } from "@/lib/supabaseServer";
import { bumpVoiceUsage, DAILY_VOICE_CAP } from "@/lib/voiceUsage";

// Voice logging: a short clip in, the words said out. The words then go
// through the same reader and confirm panel as typed text, in the browser.
// Signed-in lifters who allowed AI only, capped per day; audio isn't stored.

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const VOCAB = [...new Set(ALIAS.map(([, name]) => name)), "sets", "reps", "RPE", "kilos", "pounds"];

const apiKey = () => process.env.GROQ_API_KEY || "";

/** Lets the app hide the mic until a speech key is configured. */
export async function GET() {
  return NextResponse.json({ ready: apiKey() !== "" });
}

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Invalid body" }, { status: 400 });

  // Same consent rule as the coach: no consent, nothing leaves for an AI service.
  if (form.get("ai") !== "true") return NextResponse.json({ error: "consent" }, { status: 403 });

  const key = apiKey();
  if (!key) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const supa = supabaseFromRequest(req);
  const user = supa ? (await supa.client.auth.getUser()).data.user : null;
  if (!supa || !user) return NextResponse.json({ error: "Sign in" }, { status: 401 });

  const audio = form.get("audio");
  const clip = audio instanceof Blob ? audio : null;
  const check = checkClip(clip);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });

  const usage = await bumpVoiceUsage(supa.client, DAILY_VOICE_CAP);
  if (!usage.allowed) return NextResponse.json({ error: "limit" }, { status: 429 });

  try {
    const text = await transcribe(clip as Blob, { apiKey: key, vocab: VOCAB, timeoutMs: 15000 });
    return NextResponse.json({ text });
  } catch (err) {
    console.error("Transcription failed", err);
    const status = err instanceof SpeechError ? err.status : 502;
    return NextResponse.json({ error: "unavailable" }, { status });
  }
}
