/**
 * Recurring schedules ("fridge 24/7", "fan 22:00–06:00 daily", "pump 30 min daily").
 *
 * A schedule generates one session per occurrence once the occurrence has started. Each
 * generated session carries (scheduleId, local date), so generation is idempotent, and a
 * deleted day is remembered as a skip and never regenerated. Editing a day edits its session.
 */
import { localDate, localMidnightMs } from "../tariff/engine";
import type { Device, NewSession, Schedule } from "../model";

const DAY_MS = 86_400_000;
export const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
export const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type Recurrence = { freq: "DAILY" } | { freq: "WEEKLY"; days: number[] };

/** Parse the small RRULE subset Viduli uses. */
export function parseRrule(rrule: string): Recurrence {
  const parts = Object.fromEntries(rrule.split(";").map((p) => p.split("=") as [string, string]));
  if (parts.FREQ === "DAILY") return { freq: "DAILY" };
  if (parts.FREQ === "WEEKLY" && parts.BYDAY) {
    const days = parts.BYDAY.split(",").map((d) => WEEKDAYS.indexOf(d as (typeof WEEKDAYS)[number])).filter((i) => i >= 0);
    if (days.length) return { freq: "WEEKLY", days: [...new Set(days)].sort() };
  }
  throw new Error(`Unsupported schedule rule: ${rrule}`);
}

export function formatRrule(r: Recurrence): string {
  return r.freq === "DAILY" ? "FREQ=DAILY" : `FREQ=WEEKLY;BYDAY=${r.days.map((d) => WEEKDAYS[d]).join(",")}`;
}

/** Day of week (0 = Sunday) of a local "YYYY-MM-DD" date. */
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function occursOn(r: Recurrence, date: string): boolean {
  return r.freq === "DAILY" || r.days.includes(weekday(date));
}

const hhmmToMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

/** Occurrence of a schedule on a local date: [startMs, endMs). */
export function occurrence(s: Schedule, date: string): { startMs: number; endMs: number } {
  const startMs = localMidnightMs(date) + hhmmToMin(s.startTime) * 60_000;
  return { startMs, endMs: startMs + s.durationMin * 60_000 };
}

/** Human description, e.g. "Daily · 22:00 for 8 h". */
export function describeSchedule(s: Schedule): string {
  const r = parseRrule(s.rrule);
  const when = r.freq === "DAILY" ? "Daily" : r.days.length === 7 ? "Daily" : r.days.map((d) => WEEKDAY_LABELS[d]).join(", ");
  if (s.durationMin >= 1440 && s.startTime === "00:00") return `${when} · all day`;
  const h = Math.floor(s.durationMin / 60);
  const m = s.durationMin % 60;
  const dur = h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`;
  return `${when} · ${s.startTime} for ${dur}`;
}

/**
 * Sessions to create for occurrences that have started by `now` and have no session or skip
 * yet. Looks back `lookbackDays` (so a closed app catches up), never before `startsOn`.
 */
export function planScheduleSessions(
  schedules: Schedule[], devices: Device[], existing: Set<string>, now: number, lookbackDays = 35,
): NewSession[] {
  const out: NewSession[] = [];
  const today = localDate(now);
  const firstDay = localDate(now - lookbackDays * DAY_MS);
  for (const s of schedules) {
    if (!s.active) continue;
    const device = devices.find((d) => d.id === s.deviceId && !d.archived);
    if (!device) continue;
    const r = parseRrule(s.rrule);
    const avgW = device.ratedW * (s.dutyCycle ?? device.dutyCycle);
    for (let day = firstDay < s.startsOn ? s.startsOn : firstDay; day <= today; day = localDate(localMidnightMs(day) + DAY_MS + 3_600_000)) {
      if (!occursOn(r, day) || existing.has(`${s.id}|${day}`)) continue;
      const { startMs, endMs } = occurrence(s, day);
      if (startMs > now) continue;
      out.push({
        deviceId: s.deviceId, purposeId: s.purposeId, startedAt: startMs, endedAt: endMs, avgW,
        energyWh: (avgW * s.durationMin) / 60, source: "schedule", measured: false, note: null,
        scheduleId: s.id, scheduleDate: day,
      });
    }
  }
  return out;
}
