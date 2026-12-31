import { registerPlugin } from "@capacitor/core";
import { isNativeApp } from "@/lib/native";

export type HealthCardioKind = "run" | "treadmill" | "walk" | "bike" | "cycle" | "row" | string;

export interface SaveWorkoutOptions {
  kind: "strength" | "cardio";
  /** Epoch milliseconds. */
  start: number;
  /** Epoch milliseconds. */
  end: number;
  distanceKm?: number;
  cardioKind?: HealthCardioKind;
}

interface GymLogNativePlugin {
  requestHealth(): Promise<{ granted: boolean }>;
  saveWorkout(opts: SaveWorkoutOptions): Promise<void>;
  setWidgetData(opts: { nextDay: string; lastTrainingISO: string | null }): Promise<void>;
  /** Added with the microphone permission line; older app builds don't have it. */
  capabilities(): Promise<{ micReady?: boolean }>;
}

const GymLogNative = registerPlugin<GymLogNativePlugin>("GymLogNative");

/** Ask iOS for permission to save workouts to Apple Health. Resolves true if allowed. */
export async function requestHealth(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const res = await GymLogNative.requestHealth();
    return !!res.granted;
  } catch (err) {
    console.warn("requestHealth failed", err);
    return false;
  }
}

/** Save a finished workout to Apple Health. Resolves true on success. */
export async function saveWorkoutToHealth(opts: SaveWorkoutOptions): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    await GymLogNative.saveWorkout(opts);
    return true;
  } catch (err) {
    console.warn("saveWorkoutToHealth failed", err);
    return false;
  }
}

/**
 * Share the next day and the last training date (YYYY-MM-DD, or null for none)
 * with the home-screen widget, which works out "days since" itself so it stays
 * right as the days pass.
 */
export async function setWidgetData(nextDay: string, lastTrainingISO: string | null): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await GymLogNative.setWidgetData({ nextDay, lastTrainingISO });
  } catch (err) {
    console.warn("setWidgetData failed", err);
  }
}

/**
 * Whether this iPhone app build can use the microphone. Builds from before
 * voice logging lack both the permission line (iOS would close the app) and
 * this method, so a missing method means no.
 */
export async function nativeMicReady(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const res = await GymLogNative.capabilities();
    return res.micReady === true;
  } catch {
    return false;
  }
}
