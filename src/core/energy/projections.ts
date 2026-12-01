/**
 * Billing cycles, projections and session pricing.
 *
 * Pure functions over sessions: no UI or database imports. Money is derived here from stored
 * energy and the tariff version in force, never stored.
 */
import { averageRate, marginalCost as bandMarginal, unitsToNextCliff } from "../tariff/attribution";
import {
  bandCliffs, bill, billCycle, currentBlockRate, levyFactor, localDate, localMidnightMs,
  tariffInForce, touBill, touEnergyCost, touPeriodAt, type LevyOption,
} from "../tariff/engine";
import { D, Decimal, ZERO } from "../tariff/money";
import type { BandedTariff, Tariff, TouTariff } from "../tariff/schema";
import type { Session } from "../model";

const DAY_MS = 86_400_000;

export interface PricingSettings {
  /** Day of month the billing cycle starts (1–28), Asia/Colombo. */
  cycleDay: number;
  category: "domestic" | "domestic_tou";
  levy: LevyOption;
  prorateBy30: boolean;
  /**
   * Cycle-to-date kWh from the meter, when readings cover the cycle (section 4.4: "tracked,
   * or metered if readings exist"). Return null to use tracked kWh.
   */
  meteredCtd?: (start: number, end: number, now: number) => number | null;
}

/* ------------------------------------------------------------------ */
/* Time windows                                                        */
/* ------------------------------------------------------------------ */

/** Add calendar months to a "YYYY-MM-DD" date with the day clamped to `day`. */
function monthDate(y: number, m: number, day: number): string {
  const d = new Date(Date.UTC(y, m, day));
  return d.toISOString().slice(0, 10);
}

/** The billing cycle [start, end) that contains `ms`. */
export function cycleBounds(ms: number, cycleDay: number): { start: number; end: number } {
  const [y, m, d] = localDate(ms).split("-").map(Number);
  const startMonth = d >= cycleDay ? m - 1 : m - 2; // JS months are 0-based
  const start = localMidnightMs(monthDate(y, startMonth, cycleDay));
  const end = localMidnightMs(monthDate(y, startMonth + 1, cycleDay));
  return { start, end };
}

/** Local day [start, end) containing `ms`. */
export function dayBounds(ms: number): { start: number; end: number } {
  const start = localMidnightMs(localDate(ms));
  return { start, end: start + DAY_MS };
}

/** End of a session for accounting: its end, or `now` while running (never after now). */
export const sessionEnd = (s: Session, now: number) => Math.min(s.endedAt ?? now, now);

/** Wh of a session inside [from, to), counting only time up to `now`. Constant avgW assumed. */
export function sessionWhIn(s: Session, from: number, to: number, now: number): number {
  const a = Math.max(s.startedAt, from);
  const b = Math.min(sessionEnd(s, now), to);
  return b > a ? (s.avgW * (b - a)) / 3_600_000 : 0;
}

/** Wh of a whole session so far. */
export const sessionWh = (s: Session, now: number) => sessionWhIn(s, s.startedAt, Infinity, now);

/* ------------------------------------------------------------------ */
/* Cycle summary and projection                                        */
/* ------------------------------------------------------------------ */

export interface BillFigures {
  energy: Decimal;
  fixed: Decimal;
  levy: Decimal;
  total: Decimal;
}

export interface CycleSummary {
  start: number;
  end: number;
  days: number;
  elapsedDays: number;
  daysLeft: number;
  /** kWh from cycle start to now: metered when readings cover the cycle, else tracked. */
  ctdKwh: number;
  /** Tracked kWh from cycle start to now. */
  trackedCtdKwh: number;
  /** True when ctdKwh comes from meter readings. */
  fromMeter: boolean;
  dailyAvgKwh: number;
  /** ctd + daily average × days left. Equals ctd for a finished cycle. */
  projectedKwh: number;
  projectedBill: BillFigures;
  /** Projected bill ÷ projected kWh (Rs/kWh, levy included when on). */
  avgRate: Decimal;
  /** Energy rate of the block (or TOU period) in force now, levy included when on. */
  rateNow: Decimal;
  /** Next band limit above cycle-to-date units. */
  nextCliff: { cliff: number; units: number } | null;
  /** Set when the projection crosses a band limit that cycle-to-date has not. */
  cliffAhead: { cliff: number; extra: Decimal } | null;
  /** Block-limit scale in use (cycle days ÷ 30 when pro-rating is on). */
  limitScale: number;
  tariffId: string;
}

/** Summarise the billing cycle containing `at` (default: now). */
export function summarizeCycle(sessions: Session[], now: number, s: PricingSettings, tariffs: Tariff[], at = now): CycleSummary {
  const { start, end } = cycleBounds(at, s.cycleDay);
  const days = (end - start) / DAY_MS;
  const upTo = Math.min(now, end);
  const elapsedDays = Math.max(0, (upTo - start) / DAY_MS);
  const daysLeft = Math.max(0, (end - Math.max(now, start)) / DAY_MS);
  const trackedCtd = sessions.reduce((sum, x) => sum + sessionWhIn(x, start, end, now), 0) / 1000;
  const metered = s.meteredCtd?.(start, end, now) ?? null;
  const ctdKwh = metered ?? trackedCtd;
  // Avoid wild projections in the first hours of a cycle: average over at least one day.
  const dailyAvgKwh = ctdKwh / Math.max(1, elapsedDays);
  const projectedKwh = ctdKwh + dailyAvgKwh * daysLeft;
  const limitScale = s.prorateBy30 ? days / 30 : 1;
  const refMs = Math.max(start, Math.min(now, end - 1));

  if (s.category === "domestic_tou") {
    const tou = tariffInForce<TouTariff>(tariffs, "domestic_tou", refMs);
    if (!tou) throw new Error("No Time-of-Use tariff in force");
    const byPeriod: Record<string, Decimal> = {};
    for (const x of sessions) {
      const a = Math.max(x.startedAt, start);
      const b = Math.min(sessionEnd(x, now), end);
      if (b <= a) continue;
      const c = touEnergyCost(a, b, x.avgW, tou);
      for (const [k, v] of Object.entries(c.kwhByPeriod)) byPeriod[k] = (byPeriod[k] ?? ZERO).plus(v);
    }
    // Spread the projected (possibly metered) units over periods in proportion to tracked use.
    const scale = trackedCtd > 0 ? D(projectedKwh).div(trackedCtd) : D(0);
    const projected = Object.fromEntries(Object.entries(byPeriod).map(([k, v]) => [k, v.mul(scale)]));
    const tb = touBill(projected, tou, s.levy);
    const rateNow = D(touPeriodAt(now, tou).rate).mul(levyFactor(s.levy));
    return {
      start, end, days, elapsedDays, daysLeft, ctdKwh, trackedCtdKwh: trackedCtd, fromMeter: metered !== null, dailyAvgKwh, projectedKwh,
      projectedBill: { energy: tb.energy, fixed: tb.fixed, levy: tb.levy, total: tb.total },
      avgRate: projectedKwh > 0 ? tb.total.div(projectedKwh) : rateNow,
      rateNow, nextCliff: null, cliffAhead: null, limitScale, tariffId: tou.id,
    };
  }

  const tariff = tariffInForce<BandedTariff>(tariffs, "domestic", refMs);
  if (!tariff) throw new Error("No domestic tariff in force");
  const cb = billCycle(projectedKwh, start, end, tariffs, "domestic", s.levy, s.prorateBy30);
  const rateNow = D(currentBlockRate(ctdKwh, tariff, { limitScale })).mul(levyFactor(s.levy));
  const next = unitsToNextCliff(ctdKwh, tariff, limitScale);
  const crossed = bandCliffs(tariff, limitScale).find((c) => ctdKwh <= c && projectedKwh > c);
  return {
    start, end, days, elapsedDays, daysLeft, ctdKwh, trackedCtdKwh: trackedCtd, fromMeter: metered !== null, dailyAvgKwh, projectedKwh,
    projectedBill: { energy: cb.energy, fixed: cb.fixed, levy: cb.levy, total: cb.total },
    avgRate: projectedKwh > 0 ? cb.total.div(projectedKwh) : averageRate(0, tariff, s.levy, { limitScale }),
    rateNow,
    nextCliff: next ? { cliff: next.cliff, units: next.units.toNumber() } : null,
    cliffAhead: crossed === undefined ? null : {
      cliff: crossed,
      extra: cb.total.minus(bill(crossed, tariff, s.levy, { limitScale }).total),
    },
    limitScale,
    tariffId: tariff.id,
  };
}

/* ------------------------------------------------------------------ */
/* Session pricing                                                     */
/* ------------------------------------------------------------------ */

export interface SessionPrice {
  kwh: number;
  /** Average-rate cost (default figure; sessions priced this way add up to the bill). */
  avgCost: Decimal;
}

export interface MarginalPrice {
  cost: Decimal;
  before: Decimal;
  after: Decimal;
  crossedCliff: number | null;
  /** Cycle-to-date kWh when the session started. */
  baseKwh: number;
}

/**
 * A pricer for many sessions: each session is priced at the average rate of the billing cycle
 * it started in (the cycle's projection, or its actual total once finished).
 */
export function makePricer(sessions: Session[], now: number, s: PricingSettings, tariffs: Tariff[]) {
  const cache = new Map<number, CycleSummary>();
  const summaryAt = (ms: number) => {
    const key = cycleBounds(ms, s.cycleDay).start;
    let c = cache.get(key);
    if (!c) { c = summarizeCycle(sessions, now, s, tariffs, ms); cache.set(key, c); }
    return c;
  };

  return {
    summaryAt,
    /** Average-rate price of a whole session (or of its part inside [from, to)). */
    price(x: Session, from = -Infinity, to = Infinity): SessionPrice {
      const kwh = sessionWhIn(x, from, to, now) / 1000;
      return { kwh, avgCost: D(kwh).mul(summaryAt(x.startedAt).avgRate) };
    },
    /** Marginal cost: bill(base + session) − bill(base), base = cycle-to-date when it started. */
    marginal(x: Session): MarginalPrice {
      const { start, end } = cycleBounds(x.startedAt, s.cycleDay);
      const baseKwh = sessions.filter((o) => o.id !== x.id).reduce((sum, o) => sum + sessionWhIn(o, start, Math.min(x.startedAt, end), now), 0) / 1000;
      const kwh = sessionWh(x, now) / 1000;
      if (s.category === "domestic_tou") {
        const tou = tariffInForce<TouTariff>(tariffs, "domestic_tou", x.startedAt);
        const cost = tou ? touEnergyCost(x.startedAt, sessionEnd(x, now), x.avgW, tou).energy.mul(levyFactor(s.levy)) : ZERO;
        return { cost, before: ZERO, after: cost, crossedCliff: null, baseKwh };
      }
      const tariff = tariffInForce<BandedTariff>(tariffs, "domestic", x.startedAt);
      if (!tariff) throw new Error("No domestic tariff in force");
      const limitScale = s.prorateBy30 ? (end - start) / DAY_MS / 30 : 1;
      const m = bandMarginal(baseKwh, kwh, tariff, s.levy, { limitScale });
      return { ...m, baseKwh };
    },
  };
}

export type Pricer = ReturnType<typeof makePricer>;

/** Sum of average-rate cost for all sessions inside [from, to). */
export function costIn(sessions: Session[], pricer: Pricer, from: number, to: number): { kwh: number; cost: Decimal } {
  let kwh = 0;
  let cost = ZERO;
  for (const x of sessions) {
    const p = pricer.price(x, from, to);
    kwh += p.kwh;
    cost = cost.plus(p.avgCost);
  }
  return { kwh, cost };
}

/** Group a window's kWh and cost by a key (device, purpose …). */
export function breakdown<K>(sessions: Session[], pricer: Pricer, from: number, to: number, key: (s: Session) => K) {
  const out = new Map<K, { kwh: number; cost: Decimal }>();
  for (const x of sessions) {
    const p = pricer.price(x, from, to);
    if (p.kwh === 0) continue;
    const k = key(x);
    const cur = out.get(k) ?? { kwh: 0, cost: ZERO };
    out.set(k, { kwh: cur.kwh + p.kwh, cost: cur.cost.plus(p.avgCost) });
  }
  return out;
}
