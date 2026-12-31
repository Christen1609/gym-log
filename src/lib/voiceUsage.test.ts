import { describe, expect, it } from "vitest";
import { bumpVoiceUsage, type UsageClient } from "@/lib/voiceUsage";

const client = (result: { data: unknown; error: unknown }, seen: { fn?: string; args?: unknown } = {}): UsageClient => ({
  rpc: async (fn: string, args: unknown) => {
    seen.fn = fn;
    seen.args = args;
    return result;
  },
});

describe("bumpVoiceUsage", () => {
  it("counts the clip through the database function and allows it under the cap", async () => {
    const seen: { fn?: string; args?: unknown } = {};
    expect(await bumpVoiceUsage(client({ data: 3, error: null }, seen), 100)).toEqual({ allowed: true, count: 3 });
    // The cap is never sent: a caller-supplied cap would let anyone reset their own count.
    expect(seen).toEqual({ fn: "bump_voice_usage", args: {} });
  });

  it("allows the clip that reaches the cap exactly", async () => {
    expect(await bumpVoiceUsage(client({ data: 100, error: null }), 100)).toEqual({ allowed: true, count: 100 });
  });

  it("refuses the clip after the cap", async () => {
    expect(await bumpVoiceUsage(client({ data: 101, error: null }), 100)).toEqual({ allowed: false, count: 101 });
  });

  it("refuses when the count can't be recorded, so a broken counter can't run up the bill", async () => {
    expect(await bumpVoiceUsage(client({ data: null, error: { message: "down" } }), 100)).toEqual({ allowed: false, count: 0 });
  });
});
