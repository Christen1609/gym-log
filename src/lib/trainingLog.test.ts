import { describe, expect, it } from "vitest";
import { expandSetRows, fetchHistory } from "@/lib/trainingLog";

describe("expandSetRows", () => {
  const base = { sessionId: "s1", exerciseId: "e1", weight: 80, reps: 5, rpe: 8 };

  it("writes one row per set, numbered from 1, with the note on the last set only", () => {
    const rows = expandSetRows({ ...base, count: 3, note: "heavy" });
    expect(rows.map((r) => r.set_no)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.felt_note)).toEqual([null, null, "heavy"]);
    expect(rows[0]).toMatchObject({ session_id: "s1", exercise_id: "e1", weight: 80, reps: 5, rpe: 8 });
  });

  it("continues numbering when sets are appended to a session", () => {
    expect(expandSetRows({ ...base, count: 2, startAt: 4 }).map((r) => r.set_no)).toEqual([4, 5]);
  });

  it("stores an empty note as no note", () => {
    expect(expandSetRows({ ...base, count: 1, note: "" })[0].felt_note).toBeNull();
  });

  it("writes nothing for zero sets", () => {
    expect(expandSetRows({ ...base, count: 0 })).toEqual([]);
  });
});

/** A stand-in Supabase client that answers the two history queries. */
function fakeClient(tables: Record<string, { data: unknown[] | null; error: unknown }>) {
  return {
    from(table: string) {
      const res = tables[table];
      // Serves the whole table as the first page and nothing after it.
      let from = 0;
      const chain = {
        select: () => chain,
        order: () => chain,
        range: (a: number) => ((from = a), chain),
        then: (f: (v: unknown) => unknown) =>
          Promise.resolve(from === 0 || res.error ? res : { data: [], error: null }).then(f),
      };
      return chain;
    },
  } as never;
}

describe("fetchHistory", () => {
  it("joins each set to its session's ISO date and collapses per exercise", async () => {
    const history = await fetchHistory(
      fakeClient({
        exercises: { data: [{ id: "e1", name: "Back Squat", muscle_group: "Legs", is_compound: true }], error: null },
        sets: {
          data: [
            { exercise_id: "e1", session_id: "s1", set_no: 1, weight: 100, reps: 5, rpe: null, felt_note: null, sessions: { date: "2026-11-01" } },
            { exercise_id: "e1", session_id: "s1", set_no: 2, weight: 100, reps: 5, rpe: 8, felt_note: "ok", sessions: { date: "2026-11-01" } },
          ],
          error: null,
        },
      })
    );
    expect(history["Back Squat"]).toMatchObject({ group: "Legs · compound", hist: [{ iso: "2026-11-01", sets: 2, w: 100, rpe: 8, note: "ok" }] });
  });

  it("throws when a query fails", async () => {
    await expect(
      fetchHistory(fakeClient({ exercises: { data: null, error: new Error("down") }, sets: { data: [], error: null } }))
    ).rejects.toThrow("down");
  });
});

describe("fetchHistory past the database's 1000-row reply cap", () => {
  it("pages through every set instead of stopping at the first 1000", async () => {
    // 1500 sets of one exercise, one per session, so each set is its own history entry.
    const all = Array.from({ length: 1500 }, (_, i) => ({
      exercise_id: "e1",
      session_id: `s${i}`,
      set_no: 1,
      weight: 100,
      reps: 5,
      rpe: null,
      felt_note: null,
      sessions: { date: `2020-01-01` },
    }));
    const client = {
      from(table: string) {
        if (table === "exercises") {
          const res = { data: [{ id: "e1", name: "Back Squat", muscle_group: "Legs", is_compound: true }], error: null };
          return { select: () => Promise.resolve(res) };
        }
        let from = 0;
        let to = Infinity;
        const chain = {
          select: () => chain,
          order: () => chain,
          range: (a: number, b: number) => ((from = a), (to = b), chain),
          // The server never returns more than 1000 rows, whatever was asked for.
          then: (f: (v: unknown) => unknown) => Promise.resolve({ data: all.slice(from, Math.min(to + 1, from + 1000)), error: null }).then(f),
        };
        return chain;
      },
    } as never;
    const history = await fetchHistory(client);
    expect(history["Back Squat"].hist).toHaveLength(1500);
  });
});

describe("fetchHistory on a database with a lower reply cap", () => {
  it("keeps paging when pages come back shorter than asked for", async () => {
    const all = Array.from({ length: 700 }, (_, i) => ({
      exercise_id: "e1", session_id: `s${i}`, set_no: 1, weight: 100, reps: 5, rpe: null, felt_note: null, sessions: { date: "2020-01-01" },
    }));
    const client = {
      from(table: string) {
        if (table === "exercises") return { select: () => Promise.resolve({ data: [{ id: "e1", name: "Back Squat", muscle_group: "Legs", is_compound: true }], error: null }) };
        let from = 0;
        const chain = {
          select: () => chain,
          order: () => chain,
          range: (a: number) => ((from = a), chain),
          then: (f: (v: unknown) => unknown) => Promise.resolve({ data: all.slice(from, from + 500), error: null }).then(f),
        };
        return chain;
      },
    } as never;
    expect((await fetchHistory(client))["Back Squat"].hist).toHaveLength(700);
  });
});
