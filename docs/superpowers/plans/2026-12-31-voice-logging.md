# Voice Logging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:ambani-sdd (recommended) or superpowers:ambani-ep to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tap a mic, speak a set, and the existing confirm panel / coach cards appear — nothing saves without a tap.

**Architecture:** Browser records a clip (MediaRecorder) → `POST /api/transcribe` (cookie auth, AI consent, daily cap) → `speech.ts` calls Groq Whisper → text back → `spokenLog.tidySpoken` (plain code) → existing `submitText`.

**Tech Stack:** Next.js 16 route handler, React 19, Supabase (gymlog schema, RLS), Groq OpenAI-compatible transcription API, Vitest, Capacitor 8 (iOS).

**Spec:** `docs/superpowers/specs/2026-12-31-voice-logging-design.md`

## Global Constraints
- Nothing is written to the log without the lifter tapping Save/Confirm.
- Numbers in tidied text come from plain code; no AI rewrites numbers.
- Mic works only when `aiConsent === "granted"`, signed in, online.
- Clip ≤ 30 s and ≤ 2 MB; types `audio/webm`, `audio/mp4` (also accept `audio/mpeg`, `audio/ogg`, `audio/wav`, `audio/x-m4a`, with any `;codecs=` suffix).
- Daily cap: **100** clips per user per day.
- Groq: `https://api.groq.com/openai/v1/audio/transcriptions`, model `whisper-large-v3-turbo`, `language=en`, env `GROQ_API_KEY`. Missing key → 503.
- Audio is never stored. Only the daily count is.
- In the native app the mic shows only when the plugin reports `micReady: true`.
- Read `node_modules/next/dist/docs/` route-handler guide before writing the route (AGENTS.md).

## Review Focus
1. Transcript is empty / only filler ("um") → no sheet, no coach call; show "Didn't catch that".
2. Lifter taps mic twice fast / navigates away mid-recording → recorder stopped, mic track released, no double upload.
3. Mic permission denied (browser or iOS) → plain message, button returns to idle.
4. Spoken pounds when the lifter's unit is kg (and vice versa) → stored kg is correct (`185 pounds` → `83.9kg`).
5. Groq down / slow → route returns 502 within ~15 s timeout; UI says "Voice is unavailable, type instead".

---

### Task 1: Spoken-number tidying

**Files:** Create `src/lib/spokenLog.ts`, `src/lib/spokenLog.test.ts`

**Interfaces:** Produces `tidySpoken(text: string): string` and `isBlankTranscript(text: string): boolean`.

- [ ] **Step 1: Failing tests** (each `expect(tidySpoken(in)).toBe(out)` unless noted; also assert `parseLog(tidySpoken(in))` is non-null for the set cases)
  - `"Bench eighty kilos three sets of five"` → `"bench 80kg 3x5"`
  - `"squat one hundred and twenty kg, five reps for three sets"` → `"squat 120kg 3x5"`
  - `"bench 82.5 kilos 3 sets of 5 at RPE eight"` → `"bench 82.5kg 3x5 @8"`
  - `"overhead press sixty two and a half kilos five times three"` → `"overhead press 62.5kg 5x3"` ("N times M" / "N by M" → `NxM` as spoken, same as typing `5x3`)
  - `"um I did row sixty for three by eight"` → `"row 60 3x8"`
  - `"bench 185 pounds 3 sets of 5"` → `"bench 83.9kg 3x5"` (kg = round1(lb × 0.45359237))
  - `"bench eighty kilos three sets of five, felt heavy"` → `"bench 80kg 3x5, felt heavy"` (note survives for parseLog)
  - `"what should I do today?"` → unchanged except trim: `"what should I do today?"`
  - `isBlankTranscript("  um. uh ")` → true; `isBlankTranscript("bench")` → false; `isBlankTranscript("")` → true
- [ ] **Step 2:** `npx vitest run src/lib/spokenLog.test.ts` → FAIL (module missing)
- [ ] **Step 3:** Implement. Lower-case; strip fillers (`um, uh, erm, like, i did, i just did, so`); number words 0–999 incl. "and a half"/"point five" → digits; units `kilos|kilo|kilograms|kgs|kg` → `kg` glued to number; `pounds|pound|lbs|lb` → convert to kg; sets/reps patterns: `A sets of B`, `B reps for A sets`, `A by B`, `A times B`, `AxB` → `AxB`; `rpe N` / `at rpe N` → `@N`; collapse spaces. Questions (`?` or leading question word per `parseLog`) return the trimmed original.
- [ ] **Step 4:** tests PASS
- [ ] **Step 5:** commit `Voice: tidy spoken workouts into log lines`

### Task 2: Server — speech provider, clip checks, daily cap, route

**Files:** Create `src/lib/speech.ts`, `src/lib/speech.test.ts`, `src/lib/voiceUsage.ts`, `supabase/migrations/0007_voice_usage.sql`, `src/app/api/transcribe/route.ts`

**Interfaces:**
- `checkClip(file: { type: string; size: number } | null): { ok: true } | { ok: false; status: 400 | 413 | 415; error: string }`
- `transcribe(audio: Blob, opts: { apiKey: string; vocab: string[]; fetchImpl?: typeof fetch; timeoutMs?: number }): Promise<string>` — throws `SpeechError` (`.status = 502`) on non-2xx/timeout.
- `bumpVoiceUsage(client: SupabaseClient, cap: number): Promise<{ allowed: boolean; count: number }>` — calls rpc `bump_voice_usage(cap)`.
- `GET /api/transcribe` → `200 { ready: boolean }` (true when `GROQ_API_KEY` is set), so the mic stays hidden until the key exists.
- `POST /api/transcribe` form-data `audio` (Blob), `ai` = `"true"`. Responses: `200 {text}`, `400/413/415 {error}`, `401` not signed in, `403` no consent, `429 {error:"limit"}`, `502` provider failure, `503 {error:"not_configured"}`.

- [ ] **Step 1: Failing tests** in `speech.test.ts`:
  - `checkClip(null)` → 400; `{type:"audio/webm;codecs=opus", size: 1000}` → ok; `{type:"audio/mp4", size: 2*1024*1024+1}` → 413; `{type:"video/mp4", size:10}` → 415; `{type:"audio/webm", size:0}` → 400.
  - `transcribe` with fake fetch: request URL is the Groq URL, `Authorization: Bearer k`, form has `model=whisper-large-v3-turbo`, `language=en`, `prompt` containing each vocab word; returns `json.text.trim()`.
  - fake fetch returning 500 → rejects with `status 502`; fake fetch that never resolves with `timeoutMs: 20` → rejects with 502.
- [ ] **Step 2:** run → FAIL
- [ ] **Step 3:** Implement `speech.ts` (`import "server-only"` is NOT used here so tests can import it; keep it free of browser APIs). Migration:
  ```sql
  create table if not exists gymlog.voice_usage (
    user_id uuid not null references auth.users(id) on delete cascade,
    day date not null default (now() at time zone 'utc')::date,
    count int not null default 0,
    primary key (user_id, day));
  alter table gymlog.voice_usage enable row level security;
  create policy "own voice usage" on gymlog.voice_usage for select using (auth.uid() = user_id);
  create or replace function gymlog.bump_voice_usage(cap int) returns int
  language plpgsql security definer set search_path = '' as $$
  declare uid uuid := auth.uid(); n int;
  begin
    if uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
    insert into gymlog.voice_usage (user_id, day, count) values (uid, (now() at time zone 'utc')::date, 1)
    on conflict (user_id, day) do update set count = gymlog.voice_usage.count + 1
    returning count into n;
    return n;
  end $$;
  revoke execute on function gymlog.bump_voice_usage(int) from anon;
  notify pgrst, 'reload schema';
  ```
  `bumpVoiceUsage` → `allowed = count <= cap`. Route: `supabaseFromRequest` + `auth.getUser()` (401), `ai` field (403), `GROQ_API_KEY` (503), `checkClip`, `bumpVoiceUsage(client, 100)` (429), vocab = `Object.values(ALIAS)` names + `["sets","reps","RPE","kilos","pounds"]`, `transcribe` with 15000 ms timeout, `export const maxDuration = 30`.
- [ ] **Step 4:** tests PASS, `npx tsc --noEmit` clean
- [ ] **Step 5:** commit `Voice: transcribe route with Groq Whisper and a daily cap`

### Task 3: Browser — recorder, client, mic availability

**Files:** Create `src/lib/voiceRecorder.ts`, `src/lib/transcribeClient.ts`, `src/lib/voice.test.ts`

**Interfaces:**
- `pickMimeType(isSupported: (t: string) => boolean): string | null` — order `audio/webm;codecs=opus`, `audio/webm`, `audio/mp4`.
- `startRecording(opts?: { maxMs?: number /*30000*/ }): Promise<Recording>`; `Recording = { stop(): Promise<Blob>; cancel(): void }` — stops tracks on stop/cancel; auto-stops at maxMs.
- `type MicStatus = "ready" | "hidden" | "needs-consent" | "offline"`; `micStatus(i: { authed: boolean; aiConsent: "granted"|"denied"|null; online: boolean; recorderSupported: boolean; native: boolean; nativeMicReady: boolean; serverReady: boolean }): MicStatus` — hidden if !authed, !serverReady, !recorderSupported, or (native && !nativeMicReady); then needs-consent; then offline; else ready.
- `voiceServerReady(fetchImpl?: typeof fetch): Promise<boolean>` — GET `/api/transcribe`, false on any failure.
- `type TranscribeResult = { ok: true; text: string } | { ok: false; message: string }`; `sendClip(blob: Blob, fetchImpl?: typeof fetch): Promise<TranscribeResult>` — never throws.
- Messages (exact copy): 429 `"Voice limit reached for today — type instead."`; 503 `"Voice isn't set up yet — type instead."`; 401 `"Sign in to use voice."`; 403 `"Turn on AI in Settings to use voice."`; network error / other `"Voice is unavailable right now — type instead."`

- [ ] **Step 1: Failing tests:** `pickMimeType` picks first supported / null; `micStatus` truth table (6 cases incl. native without micReady → hidden); `sendClip` posts form-data with `audio` and `ai=true` to `/api/transcribe`, maps 200 `{text:" hi "}` → `{ok:true,text:"hi"}`, each status above → its message, rejected fetch → unavailable message.
- [ ] **Step 2:** run → FAIL
- [ ] **Step 3:** Implement (recorder uses `navigator.mediaDevices.getUserMedia({audio:true})` + `MediaRecorder` with `pickMimeType(MediaRecorder.isTypeSupported)`).
- [ ] **Step 4:** PASS
- [ ] **Step 5:** commit `Voice: recorder, upload client and mic availability`

### Task 4: iPhone mic permission and capability

**Files:** Modify `ios/App/App/Info.plist`, `ios/App/App/GymLogNativePlugin.swift`, `src/lib/nativeBridge.ts`

**Interfaces:** `nativeMicReady(): Promise<boolean>` — false off-native or when the method is missing/throws.

- [ ] Add `NSMicrophoneUsageDescription` = `"Gym Log listens only while you tap the mic, to write down the set you say."`
- [ ] Swift: `CAPPluginMethod(#selector(capabilities(_:)))` resolving `["micReady": true]`.
- [ ] TS: add `capabilities(): Promise<{ micReady?: boolean }>` to the plugin interface; `nativeMicReady` wraps it in try/catch.
- [ ] `npx tsc --noEmit` clean; commit `Voice: iPhone microphone permission and capability flag`

### Task 5: UI wiring

**Files:** Create `src/components/MicButton.tsx`; modify `src/lib/useGymLog.ts`, `src/components/screens/TodayScreen.tsx`, `src/components/screens/ChatScreen.tsx`, `src/components/sheets/ParseSheet.tsx`, `src/components/screens/SettingsScreen.tsx`, `src/app/privacy/page.tsx`, `src/components/IconSprite.tsx`; test in `src/lib/spokenLog.test.ts`

**Interfaces:**
- `useGymLog` adds `submitSpoken(transcript: string): "sheet" | "coach" | "blank"` and `rawFromVoice: boolean` (true while the parse sheet came from voice; reset on close/save), `online: boolean`, `nativeMicReady: boolean`.
- Pure helper in `spokenLog.ts`: `routeSpoken(transcript: string): { kind: "blank" } | { kind: "set"; text: string } | { kind: "coach"; text: string }` — blank via `isBlankTranscript`; `set` when `parseLog(tidySpoken(t))` non-null (text = tidied); else `coach` with the raw trimmed transcript.
- `<MicButton state={state} />` — idle / recording (elapsed s) / sending; inline message line under composer for errors and "Didn't catch that — try again." for blank.

- [ ] **Step 1: Failing tests** for `routeSpoken`: `"um"` → blank; `"bench eighty kilos three sets of five"` → set `"bench 80kg 3x5"`; `"did bench 80 for 5 three times then rows"` → coach with raw text.
- [ ] **Step 2:** FAIL → **Step 3:** implement `routeSpoken`, `submitSpoken` (set → `setParsed/ setRaw(transcript) / setSheet("parse")`, `rawFromVoice=true`; coach → `say(text)` and switch to chat screen), MicButton (cancels recording on unmount; ignores taps while sending), mic icon symbol `i-mic`, ParseSheet shows `You said: “…”` with mic icon when `rawFromVoice`, Settings AI section + privacy copy: "Voice clips are sent to Groq to be written down and are not stored."
- [ ] **Step 4:** `npm test`, `npx tsc --noEmit`, `npm run lint` clean
- [ ] **Step 5:** commit `Voice: mic button on Today and Coach, voice-aware confirm panel`

### Task 6: Ship

- [ ] Fresh-agent review of the whole branch (code-review skill); fix findings.
- [ ] `npm run build` passes.
- [ ] Apply migration 0007 to Supabase (`supabase db push` / linked project); verify `voice_usage` exists.
- [ ] Push to `main`; confirm Vercel deploy and iOS CI green. Key stays unset → mic shows "Voice isn't set up yet" until `GROQ_API_KEY` is added.
