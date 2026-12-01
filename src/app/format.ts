/**
 * Display formatting for times and durations. All wall-clock values are Asia/Colombo.
 */
import { localDate, localMidnightMs, tzOffsetMinutes, LK_TZ } from "@/core/tariff/engine";

const OFFSET = tzOffsetMinutes(LK_TZ) * 60_000;

/** "HH:MM" Colombo time. */
export const timeOf = (ms: number) => new Date(ms + OFFSET).toISOString().slice(11, 16);

/** "YYYY-MM-DD" Colombo date (for <input type="date">). */
export const dateOf = (ms: number) => localDate(ms);

/** Epoch ms from a Colombo date and "HH:MM". */
export const msOf = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return localMidnightMs(date) + (h * 60 + m) * 60_000;
};

/** "Tue 10 Nov" (with "Today"/"Yesterday"). */
export function dayLabel(date: string, now = Date.now()): string {
  const today = localDate(now);
  if (date === today) return "Today";
  if (date === localDate(now - 86_400_000)) return "Yesterday";
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** "2 h 05 min", "45 min", "30 s". */
export function durationLabel(ms: number): string {
  const totalMin = Math.floor(ms / 60_000);
  if (totalMin < 1) return `${Math.max(0, Math.floor(ms / 1000))} s`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

/** "01:23:45" for running timers. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** Watts: "70 W", "1.1 kW". */
export function wattsLabel(w: number): string {
  if (w >= 1000) return `${(w / 1000).toLocaleString("en-LK", { maximumFractionDigits: 2 })} kW`;
  return `${w.toLocaleString("en-LK", { maximumFractionDigits: 1 })} W`;
}
