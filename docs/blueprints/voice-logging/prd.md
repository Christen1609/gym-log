# Voice logging: speak your workout

## What
A mic button next to the text box on Today and Coach. The lifter taps it, says what they did
("bench eighty kilos, three sets of five, felt heavy"), and the app writes it down and asks them to
confirm, exactly as it does for typed text today.

## How it fits the app that exists
The app already does the hard part for typed text:
- `parseLog` (src/lib/gymlog.ts) reads "bench 80kg 3x5" into one set and opens the
  "Parsed — check before saving" panel (ParseSheet).
- Anything it can't read goes to the coach, which can propose `log_sets` / `log_cardio` cards the lifter
  must tap Confirm on (src/lib/coachActions.ts).

So voice only has to turn speech into text, tidy spoken numbers into the shape `parseLog`
understands, and hand it to the same `submitText` path. Nothing is saved without a tap.

## Speech model
An open speech-to-text model from Hugging Face: Whisper large-v3-turbo (openai/whisper-large-v3-turbo).

## Hosting (cost)
| Option | Cost | Notes |
|---|---|---|
| **A. Hosted Whisper, pay per second (Groq or HF Inference Providers)** | Roughly $0.04 per hour of audio on Groq, 10s minimum per clip, so about $0.0001 a clip | No server to run, fast (well under a second), same open model. **Recommended to start.** |
| B. In the phone/browser (transformers.js + Whisper-tiny/base or Moonshine from HF) | $0 | ~40–150 MB one-time download, slower on older iPhones, weaker on gym noise. Good phase 2 for privacy/offline. |
| C. Apple on-device speech (iOS) / Web Speech API | $0 | Not a Hugging Face model; quality fine for short phrases. Possible free fallback. |
| D. Self-host on a GPU (HF Inference Endpoints, Modal, RunPod) | ~$0.40–1.00+/hour while on; scale-to-zero means 10–60s cold starts | Only worth it at very high volume. |

Rough monthly cost for A: 100 active lifters × 20 clips a day × 30 days = 60,000 clips ≈ 167 billed hours ≈ $7/month.

## Guardrails
- Signed-in only; per-person daily cap (e.g. 100 clips); clips capped at 30 seconds / 2 MB.
- Audio is sent to the provider and not stored by the app; the privacy page says so.
- iPhone app needs a microphone permission line.
