import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/IconSprite";
import { MicButton } from "@/components/MicButton";
import { ThemeToggle } from "@/components/ThemeToggle";
import { formatClock, restRemaining } from "@/lib/gymlog";
import type { GymLogState } from "@/lib/useGymLog";

const SUGGESTIONS = ["What's today?", "Am I stalling?", "What is RPE?", "Log a set, or ask the coach…"];
const REST_PRESETS = [60, 90, 120, 180];

/**
 * Workout clock and rest timer. The clock runs only after "Start workout"; the
 * rest pills work either way. Ticking happens in the hook, so this only renders.
 */
function WorkoutCard({ state }: { state: GymLogState }) {
  const { workoutStartedAt, restEndsAt, nowMs } = state;
  const elapsed = workoutStartedAt === null ? 0 : Math.floor((nowMs - workoutStartedAt) / 1000);
  const remaining = restEndsAt === null ? 0 : restRemaining(restEndsAt, nowMs);

  return (
    <div className="card" style={{ padding: 14, marginBottom: 18, gap: 12 }}>
      {workoutStartedAt === null ? (
        <button type="button" className="btn btn-secondary btn-block" onClick={state.startWorkout}>
          Start workout
        </button>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="num" style={{ flex: 1, fontSize: 15, fontWeight: 600 }}>
            Workout · {formatClock(elapsed)}
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={state.endWorkout}
            style={{ minHeight: 36, padding: "6px 14px" }}
          >
            End
          </button>
        </div>
      )}

      {restEndsAt !== null ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="num" style={{ flex: 1, fontFamily: "var(--font-heading)", fontSize: 34, lineHeight: 1, letterSpacing: "-.02em" }}>
            Rest {formatClock(remaining)}
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={state.cancelRest}
            style={{ minHeight: 36, padding: "6px 14px" }}
          >
            Skip
          </button>
        </div>
      ) : (
        <div className="xscroll" style={{ display: "flex", gap: 7, alignItems: "center" }}>
          <span className="micro" style={{ paddingRight: 4 }}>
            Rest
          </span>
          {REST_PRESETS.map((s) => (
            <button key={s} type="button" className="pill num" onClick={() => state.startRest(s)}>
              {formatClock(s)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TodayScreen({ state }: { state: GymLogState }) {
  const draftRef = useRef<HTMLInputElement>(null);
  const [empty, setEmpty] = useState(true);
  const [sugI, setSugI] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setSugI((i) => (i + 1) % SUGGESTIONS.length), 2600);
    return () => clearInterval(id);
  }, []);

  const send = () => {
    const el = draftRef.current;
    if (!el) return;
    state.submitText(el.value);
    el.value = "";
    setEmpty(true);
  };

  return (
    <div className="screen" style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div
        style={{
          flex: "none",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "60px 18px 8px",
        }}
      >
        <div style={{ fontFamily: "var(--font-heading)", fontSize: 21, lineHeight: 1 }}>Gym Log</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <ThemeToggle onToggle={state.toggleTheme} />
          <button
            className="btn btn-secondary btn-icon"
            onClick={state.openMenu}
            style={{ width: 36, height: 36 }}
            aria-label="Menu"
          >
            <Icon name="menu" size={20} filled strokeWidth={0} />
          </button>
        </div>
      </div>

      <div className="scroll" style={{ flex: 1, minHeight: 0, padding: "0 18px 8px" }}>
        <div className="xscroll" style={{ display: "flex", gap: 7, padding: "8px 0 14px" }}>
          <span className="micro" style={{ alignSelf: "center", paddingRight: 4, display: "flex", alignItems: "center", gap: 5 }}>
            <Icon name="repeat" size={13} />
            Rotation
          </span>
          {state.rotation.map((d) => (
            <button
              key={d.name}
              type="button"
              className="pill"
              data-active={d.active ? "true" : "false"}
              aria-pressed={d.active}
              onClick={d.setNext}
            >
              {d.name}
            </button>
          ))}
        </div>

        <h1 style={{ fontSize: 40, margin: "0 0 6px", letterSpacing: "-.02em" }}>{state.dayTitle}</h1>
        <p style={{ margin: "0 0 8px", fontSize: 13.5, opacity: 0.6 }}>{state.currentDaySub}</p>
        {!state.dayIsAuto && (
          <button
            type="button"
            onClick={state.clearDayOverride}
            style={{
              margin: "0 0 20px",
              padding: 0,
              border: 0,
              background: "none",
              font: "inherit",
              fontSize: 12,
              opacity: 0.55,
              textDecoration: "underline",
              cursor: "pointer",
              color: "inherit",
            }}
          >
            Picked by hand — back to the rotation
          </button>
        )}
        {state.dayIsAuto && <div style={{ height: 12 }} />}

        <WorkoutCard state={state} />

        {(state.pendingCount > 0 || state.offlineMode) && (
          <div className="micro" role="status" style={{ marginBottom: 14 }}>
            {state.pendingCount > 0 ? `Offline — ${state.pendingCount} saved, will sync` : "Offline"}
          </div>
        )}

        {state.logged.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <div className="micro" style={{ marginBottom: 8, color: "var(--color-accent-2)" }}>
              Logged today
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {state.logged.map((s, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "11px 15px",
                    borderRadius: 22,
                    background: "color-mix(in srgb, var(--color-accent-2) 16%, transparent)",
                  }}
                >
                  <Icon name="check" size={15} strokeWidth={3} style={{ color: "var(--color-accent-2)", flex: "none" }} />
                  <span style={{ fontSize: 14, fontWeight: 600, flex: 1 }}>{s.name}</span>
                  <span className="num" style={{ fontSize: 13, opacity: 0.75 }}>
                    {s.summary}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {state.gaps && (
          <div
            role="status"
            style={{
              marginBottom: 18,
              padding: "14px 16px",
              borderRadius: 22,
              background: "color-mix(in srgb, var(--color-accent) 14%, transparent)",
            }}
          >
            <div className="micro" style={{ marginBottom: 6 }}>
              Not noted last {state.gaps.day.toLowerCase()} day · {state.gaps.date}
            </div>
            <p style={{ margin: "0 0 8px", fontSize: 13.5, lineHeight: 1.45 }}>
              Note these today so the read-out can track them:
            </p>
            <ul style={{ margin: "0 0 12px", paddingLeft: 18, fontSize: 14, lineHeight: 1.6 }}>
              {state.gaps.items.map((g) => (
                <li key={g.exercise}>
                  <strong>{g.exercise}</strong> — {g.missing}
                </li>
              ))}
            </ul>
            <button className="btn btn-secondary" onClick={state.dismissGaps} style={{ minHeight: 40, width: "100%" }}>
              Got it
            </button>
          </div>
        )}

        <div className="micro" style={{ marginBottom: 8 }}>
          Planned · last time
        </div>
        {state.todayPlan.length === 0 && (
          <div
            style={{
              padding: "18px 16px",
              borderRadius: 22,
              background: "var(--color-surface)",
              fontSize: 13.5,
              opacity: 0.65,
              lineHeight: 1.45,
            }}
          >
            Nothing logged for {state.dayTitle.toLowerCase()} yet. Log a set below and it will show up here next time.
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {state.todayPlan.map((ex) => (
            <button
              key={ex.name}
              className="row"
              onClick={ex.open}
              style={{ background: "var(--color-surface)", padding: "15px 16px" }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: "var(--font-heading)", fontSize: 16.5, lineHeight: 1.2, marginBottom: 4 }}>
                  {ex.name}
                </div>
                <div className="num" style={{ fontSize: 12.5, opacity: 0.62 }}>
                  {ex.last}
                </div>
              </div>
              <span className="tag tag-neutral num" style={{ flex: "none" }}>
                {ex.est}
              </span>
              <Icon name="chev" size={17} style={{ opacity: 0.4, flex: "none" }} />
            </button>
          ))}
        </div>
      </div>

      <div style={{ flex: "none", padding: "10px 18px 30px" }}>
        <div style={{ display: "flex", gap: 9, alignItems: "center" }}>
          <div style={{ position: "relative", flex: 1 }}>
            <input
              className="input"
              name="draft"
              ref={draftRef}
              aria-label="Log a set, or ask the coach"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  send();
                }
              }}
              onChange={(e) => setEmpty(e.currentTarget.value === "")}
              style={{ width: "100%", minHeight: 46, fontSize: 14.5 }}
            />
            {empty && (
              <span className="ph-rotate" aria-hidden="true">
                <span key={sugI}>{SUGGESTIONS[sugI]}</span>
              </span>
            )}
          </div>
          <MicButton state={state} />
          <button
            className="btn btn-primary btn-icon"
            onClick={send}
            style={{ width: 46, height: 46, flex: "none" }}
            aria-label="Send"
          >
            <Icon name="up" size={19} />
          </button>
        </div>
      </div>
    </div>
  );
}
