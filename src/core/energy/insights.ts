/**
 * Insights math: PC minute tagging, tracked vs. metered, daily series, heatmap and tips.
 * Pure functions, no UI or database imports.
 */
import { localDate, localMidnightMs, LK_TZ, tzOffsetMinutes } from "../tariff/engine";
import { D, Decimal, ZERO } from "../tariff/money";
import type { AppRule, Device, MeterReading, PcMinute, Purpose, Session } from "../model";
import { sessionEnd, sessionWhIn, type Pricer } from "./projections";

const HOUR = 3_600_000;
const DAY = 86_400_000;

/* ------------------------------------------------------------------ */
/* PC minutes → purpose                                                */
/* ------------------------------------------------------------------ */

/**
 * Purpose for one PC minute: Idle if no input for 5 minutes, else the app rule for the
 * foreground executable, else the device's default purpose.
 */
export function purposeForMinute(m: PcMinute, rules: AppRule[], purposes: Purpose[], fallbackId: number): number {
  if (m.idle) {
    const idle = purposes.find((p) => p.isDefault && p.name === "Idle");
    if (idle) return idle.id;
  }
  if (m.processName) {
    const r = rules.find((x) => x.processName.toLowerCase() === m.processName!.toLowerCase());
    if (r) return r.purposeId;
  }
  return fallbackId;
}

/* ------------------------------------------------------------------ */
/* Tracked vs. metered                                                 */
/* ------------------------------------------------------------------ */

export interface Metered {
  /** Units between the two readings. */
  kwh: number;
  fromMs: number;
  toMs: number;
  /** False when no reading exists at or before the cycle start (covers part of the cycle). */
  fullCycle: boolean;
}

/**
 * Metered units for a cycle: latest reading in the cycle minus the last reading at or
 * before its start (or the first reading inside it if there is none). Null if < 2 readings.
 */
export function meteredForCycle(readings: MeterReading[], start: number, end: number): Metered | null {
  const sorted = [...readings].sort((a, b) => a.readAt - b.readAt);
  const inCycle = sorted.filter((r) => r.readAt >= start && r.readAt < end);
  const before = sorted.filter((r) => r.readAt < start).at(-1);
  const base = before ?? inCycle[0];
  const last = inCycle.at(-1);
  if (!base || !last || last === base || last.readAt <= base.readAt) return null;
  return { kwh: Math.max(0, last.readingKwh - base.readingKwh), fromMs: Math.max(base.readAt, start), toMs: last.readAt, fullCycle: !!before };
}

/** Tracked kWh in a window. */
export function trackedKwh(sessions: Session[], from: number, to: number, now: number): number {
  return sessions.reduce((s, x) => s + sessionWhIn(x, from, to, now), 0) / 1000;
}

/**
 * Cycle-to-date kWh from the meter when possible: metered units up to the latest reading
 * plus tracked units since then. Null when the readings don't cover the cycle start.
 */
export function meteredCycleToDate(readings: MeterReading[], sessions: Session[], start: number, end: number, now: number): number | null {
  const m = meteredForCycle(readings, start, end);
  if (!m || !m.fullCycle) return null;
  // The base reading may be a little before the cycle start; scale it to the cycle.
  return m.kwh + trackedKwh(sessions, m.toMs, Math.min(now, end), now);
}

/* ------------------------------------------------------------------ */
/* Series                                                              */
/* ------------------------------------------------------------------ */

/** Local dates from `from` to `to` (exclusive end), Colombo time. */
export function datesBetween(from: number, to: number): string[] {
  const out: string[] = [];
  for (let d = localDate(from); localMidnightMs(d) < to; d = localDate(localMidnightMs(d) + DAY + HOUR)) out.push(d);
  return out;
}

/** Daily cost per purpose: [{ date, total, [purposeId]: Rs }]. */
export function dailyByPurpose(sessions: Session[], pricer: Pricer, from: number, to: number) {
  return datesBetween(from, to).map((date) => {
    const a = Math.max(localMidnightMs(date), from);
    const b = Math.min(localMidnightMs(date) + DAY, to);
    const row: Record<string, number | string> = { date };
    let total = 0;
    for (const s of sessions) {
      const c = pricer.price(s, a, b).avgCost.toNumber();
      if (c === 0) continue;
      row[s.purposeId] = ((row[s.purposeId] as number) ?? 0) + c;
      total += c;
    }
    row.total = total;
    return row;
  });
}

/** kWh by hour of day (0–23) × weekday (0 = Sunday), Colombo time. */
export function heatmap(sessions: Session[], from: number, to: number, now: number): number[][] {
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const off = tzOffsetMinutes(LK_TZ) * 60_000;
  for (const s of sessions) {
    const a0 = Math.max(s.startedAt, from);
    const b0 = Math.min(sessionEnd(s, now), to);
    for (let a = a0; a < b0;) {
      const nextHour = Math.floor((a + off) / HOUR) * HOUR + HOUR - off;
      const b = Math.min(nextHour, b0);
      const local = new Date(a + off);
      grid[local.getUTCDay()][local.getUTCHours()] += (s.avgW * (b - a)) / HOUR / 1000;
      a = b;
    }
  }
  return grid;
}

/** Totals by any key, sorted by cost. */
export function totalsBy<K>(sessions: Session[], pricer: Pricer, from: number, to: number, key: (s: Session) => K) {
  const m = new Map<K, { kwh: number; cost: Decimal }>();
  for (const s of sessions) {
    const p = pricer.price(s, from, to);
    if (p.kwh === 0) continue;
    const cur = m.get(key(s)) ?? { kwh: 0, cost: ZERO };
    m.set(key(s), { kwh: cur.kwh + p.kwh, cost: cur.cost.plus(p.avgCost) });
  }
  return [...m.entries()].map(([k, v]) => ({ key: k, ...v })).sort((a, b) => b.cost.cmp(a.cost));
}

/* ------------------------------------------------------------------ */
/* Plain-language tips                                                 */
/* ------------------------------------------------------------------ */

export interface TipInput {
  byDevice: { key: number; kwh: number; cost: Decimal }[];
  devices: Device[];
  totalCost: Decimal;
  projectedKwh: number;
  nextCliff: { cliff: number; units: number } | null;
  untrackedKwh: number | null;
  meteredKwh: number | null;
}

export function tips(t: TipInput): string[] {
  const out: string[] = [];
  const top = t.byDevice[0];
  if (top && t.totalCost.gt(0)) {
    const d = t.devices.find((x) => x.id === top.key);
    const pct = top.cost.div(t.totalCost).mul(100).toDecimalPlaces(0).toNumber();
    if (d && pct >= 20) out.push(`Your ${d.name.toLowerCase()} is ${pct}% of the cost in this period.`);
  }
  const heater = t.byDevice.find((x) => t.devices.find((d) => d.id === x.key)?.category === "Water heating");
  if (heater && top && heater !== top) {
    out.push("Instant shower heaters draw 3–4.5 kW. A few minutes less per shower adds up quickly.");
  }
  if (t.nextCliff && t.projectedKwh > t.nextCliff.cliff) {
    out.push(`You're on track to pass ${t.nextCliff.cliff} units. Above it every unit costs more, so trimming ${D(t.projectedKwh - t.nextCliff.cliff).toDecimalPlaces(1)} units this cycle avoids the jump.`);
  } else if (t.nextCliff && t.nextCliff.units < 15) {
    out.push(`Only ${D(t.nextCliff.units).toDecimalPlaces(1)} units left before the ${t.nextCliff.cliff}-unit price cliff.`);
  }
  if (t.untrackedKwh !== null && t.meteredKwh && t.untrackedKwh / t.meteredKwh > 0.25) {
    out.push(`${Math.round((t.untrackedKwh / t.meteredKwh) * 100)}% of what your meter recorded isn't tracked. Adding a fridge, fan or lights schedule usually closes most of the gap.`);
  }
  return out;
}
