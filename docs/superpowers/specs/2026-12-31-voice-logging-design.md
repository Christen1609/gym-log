# Voice logging — design

Status: awaiting approval · Blueprint: `docs/blueprints/voice-logging/` (prd.md, floorplan)

## Intent
Lifters mid-workout don't want to type. They tap a mic, say "bench eighty kilos three sets of five",
and the app writes it down and asks them to confirm, the same way typed entries work today.

## Goals
- A mic button on Today and Coach chat that records a short clip and turns it into text.
- Spoken text goes through the **existing** `submitText` path: one recognisable set opens the
  "Parsed — check before saving" panel; anything else goes to the coach, which proposes cards to Confirm.
- Cheap: pay-per-second hosted Whisper, a per-person daily cap, no servers to run.

## Non-goals
- Live word-by-word captions, wake words, hands-free continuous listening.
- On-device Whisper (possible phase 2; the provider sits behind one file).
- Fixing the existing log reader beyond what speech needs.

## Anti-goals (a failure even if it "works")
- Anything saved without a tap.
- AI inventing numbers: spoken numbers are tidied by plain code; the coach path keeps its existing
  sanitising of proposals.
- Audio stored by us, or sent anywhere when the lifter declined AI.
- The iPhone app crashing because the mic is used before the app build has a microphone permission line.

## Approaches considered
| | Approach | Trade-off |
|---|---|---|
| **Chosen** | **Hosted Whisper large-v3-turbo on Groq** (open HF model), via a Next.js route | ~$0.04/audio-hour (~$0.0001/clip), sub-second, nothing to run. Groq has a free tier that may cover early use. Needs a `GROQ_API_KEY`. |
| B | Whisper in the browser (transformers.js) | Free, private, but 40–150 MB download and slow on older iPhones; weaker in gym noise. |
| C | Apple speech / Web Speech API | Free, but not an HF model, and Web Speech is missing in Firefox and patchy in WKWebView. |
| D | Self-hosted GPU (HF Endpoints / Modal) | ~$0.40–1.00+/hr or 10–60 s cold starts. Only worth it at high volume. |

## Decisions (self-grilled, recommended answers)
1. **Mic interaction: tap to start, tap to stop**, auto-stop at 30 s. Easier with chalky hands than
   holding; one control for start/stop. Pulsing state + elapsed seconds while recording.
2. **Where:** Today and Coach chat composers, beside Send. Same `submitText` on both.
3. **AI consent gates voice.** Audio goes to a third party, so the mic only works when the existing AI
   consent is "granted". If unanswered/denied, tapping the mic explains that and links to Settings.
   No separate voice toggle (fewer settings; consent already covers "send my data to an AI service").
4. **Daily cap: 100 clips per person per day**, counted in a new `gymlog.voice_usage` table
   (user_id, day, count) with RLS to own rows and an atomic increment function. Over the cap → a
   plain "voice limit reached for today, type instead".
5. **Signed-in only.** `POST /api/transcribe` uses the same cookie-based Supabase auth as the coach;
   anonymous/demo mode hides the mic.
6. **Limits on the clip:** ≤ 30 s, ≤ 2 MB; `audio/webm` (Chrome/Android) or `audio/mp4` (iPhone),
   whichever `MediaRecorder` supports. Server rejects other types/sizes with 413/415.
7. **Speech quality:** send Groq a `prompt` with gym vocabulary and the lifter's exercise names
   (e.g. "bench press, RPE, kilos, sets of five") and `language=en`. English only for now.
8. **Spoken-number tidying (`spokenLog.ts`, plain code, unit-tested):** number words → digits
   ("eighty five" → 85, "two and a half" → 2.5), "kilos/kg/kilograms" → `kg`,
   "pounds/lbs" → converted to kg (the log stores kg), "three sets of five" / "5 reps for 3 sets" /
   "five times three" → `3x5`, "RPE eight"/"at eight" → `@8`, filler ("um", "uh", "I did") removed.
   Output that still isn't one set goes to the coach unchanged (raw transcript, not the tidied one).
9. **Confirm panel** shows "You said: …" with a mic mark for voice entries; Save/Edit unchanged.
10. **Offline:** the mic shows "Voice needs signal — type instead" and doesn't record.
11. **iPhone crash guard:** iOS kills an app that opens the mic without `NSMicrophoneUsageDescription`.
    The live site is shared with already-installed app builds, so in the native app the mic only shows
    when the native plugin reports `micReady: true` — a capability added in the same build as the
    Info.plist line. Web browsers show it whenever `MediaRecorder` exists. (Capacitor already grants the
    web view's mic request once iOS has.)
12. **Privacy:** clips are forwarded to Groq and discarded; nothing stored but the daily count.
    Privacy page and Settings AI section say so.
13. **Provider seam:** `src/lib/speech.ts` is the only file that knows about Groq
    (`https://api.groq.com/openai/v1/audio/transcriptions`, model `whisper-large-v3-turbo`).
    Missing `GROQ_API_KEY` → route returns 503 and the mic shows "voice isn't set up".

## What ships
- New: `MicButton.tsx`, `voiceRecorder.ts`, `transcribeClient.ts`, `spokenLog.ts` (+ tests),
  `app/api/transcribe/route.ts`, `speech.ts` (+ tests), `voiceUsage.ts`, migration `0007_voice_usage.sql`.
- Changed: TodayScreen, ChatScreen, ParseSheet, useGymLog (`submitSpoken`, `rawFromVoice`),
  SettingsScreen + privacy page copy, `Info.plist` (mic line), `GymLogNativePlugin.swift` +
  `nativeBridge.ts` (`micReady`).

## Rollout
1. Migration applied to Supabase; `GROQ_API_KEY` added to Vercel (production) and `.env.local`.
2. Push to `main` → Vercel deploys the web app; voice works in browsers immediately.
3. iOS CI builds; iPhone users get the mic after the next TestFlight/App Store build (until then it stays hidden).

## Left to the builder
Exact styling of the mic/recording state (match existing `btn-icon`), the silence-detection threshold
(optional; 30 s cap is the guarantee), test fixture wording.
