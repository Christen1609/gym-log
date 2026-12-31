// Per-person daily cap on voice clips, so one account can't run up the speech
// bill. The count lives in gymlog.voice_usage and is bumped atomically by the
// bump_voice_usage database function (migration 0007), pinned to auth.uid().

export const DAILY_VOICE_CAP = 100;

/** The slice of a Supabase client this needs; a fake in tests. */
export interface UsageClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

/** Counts one clip for the signed-in user. Refuses when over the cap or when the count can't be recorded. */
export async function bumpVoiceUsage(client: UsageClient, cap: number): Promise<{ allowed: boolean; count: number }> {
  // The cap is compared here, never sent: the function only counts.
  const { data, error } = await client.rpc("bump_voice_usage", {});
  if (error || typeof data !== "number") return { allowed: false, count: 0 };
  return { allowed: data <= cap, count: data };
}
