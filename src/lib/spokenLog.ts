// Turns what a lifter says into the line they would have typed, so spoken sets
// go through the same reader (parseLog) and confirm panel as typed ones.
// Plain code on purpose: the app's numbers never come from an AI.
// "bench eighty kilos three sets of five" → "bench 80kg 3x5".

import { parseLog } from "@/lib/gymlog";

const LB_TO_KG = 0.45359237;

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

// Whole-phrase fillers, longest first so "i just did" goes before "i did".
const FILLERS = ["i just did", "i have done", "i did", "um", "umm", "uh", "uhh", "erm", "er", "hmm"];

// What Whisper tends to "hear" in silence or gym noise. A whole transcript of
// one of these means nothing was said.
const SILENCE_GUESSES = new Set(["thank you", "thanks", "thank you very much", "thanks for watching", "you", "bye", "bye bye"]);

// Same test parseLog uses, so a spoken question goes to the coach untouched.
const QUESTION = /\?|^(what|why|how|should|am|is|are|can|when|do|does|give|tell)\b/;

const isNumberWord = (w: string | undefined) => w !== undefined && (w in ONES || w in TENS);
const isDigits = (w: string | undefined) => w !== undefined && /^\d+(\.\d+)?$/.test(w);

function stripFillers(text: string): string {
  let t = ` ${text} `;
  for (const f of FILLERS) t = t.replace(new RegExp(`\\s${f}(?=\\s)`, "g"), " ");
  return t;
}

/** Replaces runs of number words ("sixty two and a half") with digits ("62.5"). */
function wordsToDigits(words: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    const startsNumber = isNumberWord(w) || isDigits(w) || (w === "a" && words[i + 1] === "hundred");
    if (!startsNumber) {
      out.push(w);
      i++;
      continue;
    }

    let total = 0;
    let sawHundred = false;
    let tensOpen = false; // "sixty" can take a ones word after it ("sixty two")
    if (isDigits(w)) {
      total = parseFloat(w);
      i++;
    }
    while (i < words.length) {
      const cur = words[i];
      if (cur in TENS && total % 100 === 0) {
        total += TENS[cur];
        tensOpen = true;
        i++;
      } else if (cur in ONES && total === 0 && !sawHundred && ONES[cur] > 0 && ONES[cur] < 10 && words[i + 1] in TENS) {
        // "one twenty five" is how lifters say 125: a digit then a tens word means hundreds.
        total = ONES[cur] * 100;
        sawHundred = true;
        i++;
      } else if (cur in ONES && (tensOpen ? ONES[cur] > 0 && ONES[cur] < 10 : total % 100 === 0)) {
        total += ONES[cur];
        tensOpen = false;
        i++;
      } else if (cur === "a" && words[i + 1] === "hundred" && total === 0) {
        i++;
      } else if (cur === "hundred" && !sawHundred) {
        total = (total || 1) * 100;
        sawHundred = true;
        tensOpen = false;
        i++;
      } else if (cur === "and" && words[i + 1] === "a" && words[i + 2] === "half") {
        total += 0.5;
        i += 3;
        break;
      } else if (cur === "and" && sawHundred && isNumberWord(words[i + 1])) {
        i++;
      } else if (cur === "point" && words[i + 1] !== undefined && words[i + 1] in ONES && ONES[words[i + 1]] < 10) {
        total += ONES[words[i + 1]] / 10;
        i += 2;
        break;
      } else {
        break;
      }
    }
    out.push(String(total));
  }
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The typed-style log line for a spoken set. Questions come back trimmed and unchanged. */
export function tidySpoken(text: string): string {
  const trimmed = text.trim();
  if (QUESTION.test(trimmed.toLowerCase())) return trimmed;

  let t = trimmed.toLowerCase();
  t = t.replace(/\.(?!\d)/g, " "); // sentence full stops, not decimals
  t = t.replace(/([a-z])-(?=[a-z])/g, "$1 "); // "sixty-two" → "sixty two"
  t = t.replace(/,/g, " , ");
  t = stripFillers(t);
  t = wordsToDigits(t.split(/\s+/).filter(Boolean)).join(" ");

  t = t.replace(/(\d+(?:\.\d+)?)\s*(?:kilograms?|kilos?|kgs?)\b/g, "$1kg");
  t = t.replace(/(\d+(?:\.\d+)?)\s*(?:pounds?|lbs?)\b/g, (_, n: string) => `${round1(parseFloat(n) * LB_TO_KG)}kg`);

  t = t.replace(/\b(\d+)\s+sets?\s+of\s+(\d+)(?:\s+reps?)?\b/g, "$1x$2");
  t = t.replace(/\b(\d+)\s+reps?\s+(?:for|x|times)\s+(\d+)\s+sets?\b/g, "$2x$1");
  t = t.replace(/\b(\d+)\s+(?:by|times|x)\s+(\d+)\b/g, "$1x$2");
  t = t.replace(/\bfor\s+(\d+x\d+)/g, "$1");
  t = t.replace(/\b(?:at\s+)?rpe\s*(\d+(?:\.\d+)?)/g, "@$1");

  return arrange(t);
}

// Bits of a set that carry no words of their own.
const SET_TOKENS = /\d+x\d+|\d+(?:\.\d+)?(?:kg)?|@\d+(?:\.\d+)?|\b(?:at|reps?|sets?|rpe|for)\b/g;
const onlySetTokens = (segment: string) => segment.replace(SET_TOKENS, "").trim() === "";

/**
 * Puts a tidied line in the order the log reader expects: exercise, weight,
 * sets×reps, RPE, then ", note". Whisper's commas are dropped unless what
 * follows them is real words, and a weight said after the sets
 * ("3x5 at 80") is moved in front so it isn't read as the set count.
 */
function arrange(t: string): string {
  const segments = t.split(",").map((s) => s.trim()).filter(Boolean);
  const main = [segments[0] ?? ""];
  const notes: string[] = [];
  for (const seg of segments.slice(1)) (onlySetTokens(seg) ? main : notes).push(seg);

  let line = main.join(" ");
  const setsReps = line.match(/\b\d+x\d+\b/);
  if (setsReps) {
    line = line.replace(setsReps[0], " ");
    const weight = line.match(/(?:\bat\s+)?(?<!@)\b(\d+(?:\.\d+)?(?:kg)?)(?![\d.])/);
    line =
      weight && weight.index !== undefined
        ? `${line.slice(0, weight.index)}${weight[1]} ${setsReps[0]}${line.slice(weight.index + weight[0].length)}`
        : `${line} ${setsReps[0]}`;
  }
  line = line.replace(/\s+/g, " ").trim();
  return notes.length ? `${line}, ${notes.join(", ")}` : line;
}

/** True when nothing but silence or filler was heard. */
export function isBlankTranscript(text: string): boolean {
  const t = stripFillers(text.toLowerCase().replace(/[^a-z0-9\s]/g, " ")).replace(/\s+/g, " ").trim();
  return t === "" || SILENCE_GUESSES.has(t);
}

export type SpokenRoute = { kind: "blank" } | { kind: "set"; text: string } | { kind: "coach"; text: string };

/**
 * Where a transcript goes: nowhere if nothing was said, the confirm panel if it
 * reads as one set, otherwise the coach, in the lifter's own words (the coach
 * reads natural speech better than a half-tidied line).
 */
export function routeSpoken(transcript: string): SpokenRoute {
  if (isBlankTranscript(transcript)) return { kind: "blank" };
  const tidy = tidySpoken(transcript);
  if (parseLog(tidy)) return { kind: "set", text: tidy };
  return { kind: "coach", text: transcript.trim() };
}
