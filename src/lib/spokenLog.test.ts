import { describe, expect, it } from "vitest";
import { parseLog } from "@/lib/gymlog";
import { isBlankTranscript, routeSpoken, tidySpoken } from "@/lib/spokenLog";

describe("tidySpoken", () => {
  const sets: [string, string][] = [
    ["Bench eighty kilos three sets of five", "bench 80kg 3x5"],
    ["squat one hundred and twenty kg, five reps for three sets", "squat 120kg 3x5"],
    ["bench 82.5 kilos 3 sets of 5 at RPE eight", "bench 82.5kg 3x5 @8"],
    ["overhead press sixty two and a half kilos five times three", "overhead press 62.5kg 5x3"],
    ["um I did row sixty for three by eight", "row 60 3x8"],
    ["bench 185 pounds 3 sets of 5", "bench 83.9kg 3x5"],
    ["bench eighty kilos three sets of five, felt heavy", "bench 80kg 3x5, felt heavy"],
    ["bench one twenty five kilos three sets of five", "bench 125kg 3x5"],
    ["squat one forty kilos one set of five", "squat 140kg 1x5"],
    ["bench two twenty five pounds five sets of five", "bench 102.1kg 5x5"],
    ["bench three sets of five at eighty", "bench 80 3x5"],
    ["overhead press sixty-two and a half kilos three sets of five", "overhead press 62.5kg 3x5"],
    ["Bench, 80 kilos, 3 sets of 5.", "bench 80kg 3x5"],
    ["Squat 100 kilos, 5 reps for 3 sets, RPE 8.", "squat 100kg 3x5 @8"],
    ["Bench, 80 kilos, 3 sets of 5, felt heavy", "bench 80kg 3x5, felt heavy"],
    // Real Groq Whisper output for "bench eighty kilos, three sets of five, at RPE eight".
    [" Bench 80 kilos, 3 sets of 5, at RPE8.", "bench 80kg 3x5 @8"],
  ];

  for (const [spoken, line] of sets) {
    it(`turns "${spoken}" into "${line}" that the log reader accepts`, () => {
      expect(tidySpoken(spoken)).toBe(line);
      expect(parseLog(tidySpoken(spoken))).not.toBeNull();
    });
  }

  it("keeps the note for the log reader", () => {
    expect(parseLog(tidySpoken("bench eighty kilos three sets of five, felt heavy"))?.note).toBe("felt heavy");
  });

  it("converts pounds to kilograms before the log reader sees them", () => {
    expect(parseLog(tidySpoken("bench 185 pounds 3 sets of 5"))?.weight).toBe(83.9);
  });

  it("leaves questions alone apart from trimming", () => {
    expect(tidySpoken("  what should I do today?  ")).toBe("what should I do today?");
  });
});

describe("isBlankTranscript", () => {
  it("treats filler-only speech as blank", () => {
    expect(isBlankTranscript("  um. uh ")).toBe(true);
  });
  it("treats empty text as blank", () => {
    expect(isBlankTranscript("")).toBe(true);
  });
  it.each(["Thank you.", "you", "Thanks for watching!", "Bye."])("treats Whisper's silence guess %j as blank", (t) => {
    expect(isBlankTranscript(t)).toBe(true);
  });
  it("treats a real word as not blank", () => {
    expect(isBlankTranscript("bench")).toBe(false);
  });
});

describe("routeSpoken", () => {
  it("does nothing with filler-only speech", () => {
    expect(routeSpoken("um")).toEqual({ kind: "blank" });
  });
  it("sends one recognisable set to the confirm panel as a tidy line", () => {
    expect(routeSpoken("bench eighty kilos three sets of five")).toEqual({ kind: "set", text: "bench 80kg 3x5" });
  });
  it("hands anything else to the coach in the lifter's own words", () => {
    expect(routeSpoken(" did bench 80 for 5 three times then rows ")).toEqual({
      kind: "coach",
      text: "did bench 80 for 5 three times then rows",
    });
  });
});
