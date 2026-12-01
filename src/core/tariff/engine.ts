/**
 * Tariff engine: pure, data-driven functions that turn kWh into rupees.
 *
 * No UI, database or I/O imports here, so everything is unit-testable.
 * No tariff numbers here either: every rate, limit and charge comes from a Tariff object
 * parsed from tariffs/lk-tariffs.json.
 *
 * How the Sri Lankan domestic banded-block tariff works:
 *  - The month's total units select a *band*; the band prices *every* unit of the month.
 *    So crossing 60 or 180 units re-prices all units, not just the extra ones ("price cliffs").
 *  - Inside a band, units are charged block by block.
 *  - The fixed charge is that of the highest block reached.
 */
import { D, Decimal, Num, ZERO } from "./money";
import type { Band, BandedTariff, Tariff, TouPeriod, TouTariff } from "./schema";

/* ------------------------------------------------------------------ */
/* Levy                                                                */
/* ------------------------------------------------------------------ */

export interface LevyOption {
  /** Levy rate, e.g. 0.025 for SSCL (from the tariff file). */
  rate: number;
  /** Whether to include the levy. */
  on: boolean;
}

/** Gross-up levy: base × rate ÷ (1 − rate). */
export function levyAmount(base: Num, levy?: LevyOption): Decimal {
  if (!levy || !levy.on || levy.rate === 0) return ZERO;
  return D(base).mul(levy.rate).div(D(1).minus(levy.rate));
}

/** Multiplier that converts a pre-levy amount into a levy-inclusive amount: 1 ÷ (1 − rate). */
export function levyFactor(levy?: LevyOption): Decimal {
  if (!levy || !levy.on) return D(1);
  return D(1).div(D(1).minus(levy.rate));
}

/* ------------------------------------------------------------------ */
/* Banded-block bill                                                   */
/* ------------------------------------------------------------------ */

export interface BillLine {
  /** Lower limit of the block (kWh, exclusive). */
  fromKwh: Decimal;
  /** Upper limit of the block (kWh, inclusive); null = unbounded. */
  toKwh: Decimal | null;
  /** Units charged in this block. */
  kwh: Decimal;
  /** Rs/kWh. */
  rate: number;
  /** kwh × rate. */
  amount: Decimal;
}

export interface BandedBill {
  tariffId: string;
  units: Decimal;
  /** Index of the band in tariff.bands. */
  bandIndex: number;
  lines: BillLine[];
  energy: Decimal;
  fixed: Decimal;
  /** Index of the block whose fixed charge was applied. */
  fixedBlockIndex: number;
  levy: Decimal;
  total: Decimal;
}

export interface BillOptions {
  /**
   * Multiply every band/block limit by this factor (and nothing else).
   * Used for the "pro-rate block limits by cycle days ÷ 30" setting and for split cycles.
   * Default 1.
   */
  limitScale?: Num;
}

/** Pick the band for a month's units: first band where max is null or units ≤ max. */
export function selectBand(units: Num, tariff: BandedTariff, limitScale: Num = 1): { band: Band; index: number } {
  const u = D(units);
  const scale = D(limitScale);
  const index = tariff.bands.findIndex((b) => b.maxMonthlyKwh === null || u.lte(scale.mul(b.maxMonthlyKwh)));
  // The schema guarantees the last band is unbounded, so index is never -1.
  return { band: tariff.bands[index], index };
}

/**
 * Bill for `units` kWh in one billing month.
 *
 * bill(units):
 *   band   = first band where maxMonthlyKwh is null or units ≤ maxMonthlyKwh
 *   energy = Σ (min(units, upTo) − previousUpTo) × rate, positive portions only
 *   fixed  = fixedCharge of the highest block reached (nearest lower non-null if null)
 *   levy   = levyOn ? (energy + fixed) × rate ÷ (1 − rate) : 0
 */
export function bill(units: Num, tariff: BandedTariff, levy?: LevyOption, opts: BillOptions = {}): BandedBill {
  const u = Decimal.max(D(units), 0);
  const scale = D(opts.limitScale ?? 1);
  const { band, index: bandIndex } = selectBand(u, tariff, scale);

  const lines: BillLine[] = [];
  let energy = ZERO;
  let prev = ZERO;
  let highestReached = 0;

  band.blocks.forEach((block, i) => {
    const upTo = block.upToKwh === null ? null : scale.mul(block.upToKwh);
    const top = upTo === null ? u : Decimal.min(u, upTo);
    const kwh = Decimal.max(top.minus(prev), 0);
    // A block is "reached" if any unit falls in it (the first block is always reached).
    if (i === 0 || kwh.gt(0)) highestReached = i;
    const amount = kwh.mul(block.rate);
    lines.push({ fromKwh: prev, toKwh: upTo, kwh, rate: block.rate, amount });
    energy = energy.plus(amount);
    if (upTo !== null) prev = upTo;
  });

  // Fixed charge: highest block reached; if null, walk down to the nearest block that has one,
  // and as a last resort walk up (a band whose first block has no fixed charge).
  let fixedBlockIndex = highestReached;
  while (fixedBlockIndex > 0 && band.blocks[fixedBlockIndex].fixedCharge === null) fixedBlockIndex--;
  if (band.blocks[fixedBlockIndex].fixedCharge === null) {
    fixedBlockIndex = band.blocks.findIndex((b) => b.fixedCharge !== null);
  }
  const fixed = D(band.blocks[fixedBlockIndex].fixedCharge ?? 0);

  const lv = levyAmount(energy.plus(fixed), levy);
  return {
    tariffId: tariff.id,
    units: u,
    bandIndex,
    lines,
    energy,
    fixed,
    fixedBlockIndex,
    levy: lv,
    total: energy.plus(fixed).plus(lv),
  };
}

/** Energy rate (Rs/kWh) of the block a cycle with `units` so far is currently in. */
export function currentBlockRate(units: Num, tariff: BandedTariff, opts: BillOptions = {}): number {
  const u = Decimal.max(D(units), 0);
  const scale = D(opts.limitScale ?? 1);
  const { band } = selectBand(u, tariff, scale);
  const block = band.blocks.find((b) => b.upToKwh === null || u.lte(scale.mul(b.upToKwh)));
  return (block ?? band.blocks[band.blocks.length - 1]).rate;
}

/** Rs per hour for a load of `watts` at `rate` Rs/kWh: W ÷ 1000 × rate ÷ (1 − levy). */
export function rsPerHour(watts: Num, rate: Num, levy?: LevyOption): Decimal {
  return D(watts).div(1000).mul(rate).mul(levyFactor(levy));
}

/** All band limits in the tariff (e.g. [60, 180]) — the "price cliffs". */
export function bandCliffs(tariff: BandedTariff, limitScale: Num = 1): number[] {
  return tariff.bands
    .map((b) => b.maxMonthlyKwh)
    .filter((m): m is number => m !== null)
    .map((m) => D(m).mul(limitScale).toNumber());
}

/** All distinct block limits across bands (e.g. [30, 60, 90, 120, 180]) — for the band meter. */
export function blockMarks(tariff: BandedTariff, limitScale: Num = 1): number[] {
  const set = new Set<number>();
  tariff.bands.forEach((b) => b.blocks.forEach((k) => k.upToKwh !== null && set.add(k.upToKwh)));
  return [...set].sort((a, b) => a - b).map((m) => D(m).mul(limitScale).toNumber());
}

/* ------------------------------------------------------------------ */
/* Tariff versions                                                     */
/* ------------------------------------------------------------------ */

/** Fixed UTC offsets (minutes) for supported tariff time zones. Sri Lanka has no DST. */
const TZ_OFFSET_MIN: Record<string, number> = { "Asia/Colombo": 330 };

export function tzOffsetMinutes(tz: string): number {
  const off = TZ_OFFSET_MIN[tz];
  if (off === undefined) throw new Error(`Unsupported tariff time zone: ${tz}`);
  return off;
}

/** The default zone for evaluating effective dates and TOU windows. */
export const LK_TZ = "Asia/Colombo";

/** Colombo calendar date "YYYY-MM-DD" for a UTC epoch-ms timestamp. */
export function localDate(ms: number, tz = LK_TZ): string {
  return new Date(ms + tzOffsetMinutes(tz) * 60_000).toISOString().slice(0, 10);
}

/** UTC epoch ms of local midnight at the start of a "YYYY-MM-DD" date. */
export function localMidnightMs(date: string, tz = LK_TZ): number {
  return Date.parse(`${date}T00:00:00Z`) - tzOffsetMinutes(tz) * 60_000;
}

/** Whether a tariff version is in force on a local calendar date. */
export function isInForce(t: Tariff, date: string): boolean {
  return t.effectiveFrom <= date && (t.effectiveTo === null || date <= t.effectiveTo);
}

/** The tariff version of `category` in force at `ms` (latest effectiveFrom wins). */
export function tariffInForce<T extends Tariff = Tariff>(tariffs: Tariff[], category: string, ms: number): T | undefined {
  const date = localDate(ms);
  return tariffs
    .filter((t) => t.category === category && isInForce(t, date))
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0] as T | undefined;
}

/* ------------------------------------------------------------------ */
/* Billing cycle across a tariff change                                */
/* ------------------------------------------------------------------ */

export interface CyclePart {
  tariff: BandedTariff;
  fromMs: number;
  toMs: number;
  /** Fraction of the cycle (by days) this part covers. */
  fraction: Decimal;
  bill: BandedBill;
}

export interface CycleBill {
  units: Decimal;
  parts: CyclePart[];
  energy: Decimal;
  fixed: Decimal;
  levy: Decimal;
  total: Decimal;
}

const DAY_MS = 86_400_000;

/**
 * Bill a whole cycle [startMs, endMs). If a tariff change falls inside the cycle, split the
 * cycle at the effective date and pro-rate units, block limits and fixed charges by days.
 * `prorateBy30`: also scale block limits by cycleDays ÷ 30 (off by default; check a real bill).
 */
export function billCycle(
  units: Num,
  startMs: number,
  endMs: number,
  tariffs: Tariff[],
  category: string,
  levy?: LevyOption,
  prorateBy30 = false,
): CycleBill {
  const totalDays = D(endMs - startMs).div(DAY_MS);
  const baseScale = prorateBy30 ? totalDays.div(30) : D(1);

  // Find split points: every effectiveFrom of this category strictly inside the cycle.
  const cuts = tariffs
    .filter((t) => t.category === category)
    .map((t) => localMidnightMs(t.effectiveFrom))
    .filter((ms) => ms > startMs && ms < endMs);
  const edges = [startMs, ...[...new Set(cuts)].sort((a, b) => a - b), endMs];

  const parts: CyclePart[] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const tariff = tariffInForce<BandedTariff>(tariffs, category, edges[i]);
    if (!tariff || tariff.type !== "banded_block") throw new Error(`No banded tariff for ${category} at ${localDate(edges[i])}`);
    const fraction = edges.length === 2 ? D(1) : D(edges[i + 1] - edges[i]).div(endMs - startMs);
    const b = bill(D(units).mul(fraction), tariff, undefined, { limitScale: baseScale.mul(fraction) });
    // Fixed charge is pro-rated by the part's share of the cycle.
    const fixed = b.fixed.mul(fraction);
    parts.push({ tariff, fromMs: edges[i], toMs: edges[i + 1], fraction, bill: { ...b, fixed, total: b.energy.plus(fixed) } });
  }

  const energy = parts.reduce((s, p) => s.plus(p.bill.energy), ZERO);
  const fixed = parts.reduce((s, p) => s.plus(p.bill.fixed), ZERO);
  const lv = levyAmount(energy.plus(fixed), levy);
  return { units: D(units), parts, energy, fixed, levy: lv, total: energy.plus(fixed).plus(lv) };
}

/* ------------------------------------------------------------------ */
/* Time-of-Use                                                         */
/* ------------------------------------------------------------------ */

const toMin = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Whether local minute-of-day `m` falls in a period (periods may wrap past midnight). */
function inPeriod(p: TouPeriod, m: number): boolean {
  const f = toMin(p.from);
  const t = toMin(p.to);
  return f < t ? m >= f && m < t : m >= f || m < t;
}

/** The TOU period in force at `ms`. */
export function touPeriodAt(ms: number, tariff: TouTariff): TouPeriod {
  const local = ms + tzOffsetMinutes(tariff.timezone) * 60_000;
  const m = Math.floor((((local % DAY_MS) + DAY_MS) % DAY_MS) / 60_000);
  const p = tariff.periods.find((x) => inPeriod(x, m));
  if (!p) throw new Error(`TOU periods do not cover minute ${m}`);
  return p;
}

export interface TouSegment {
  period: string;
  rate: number;
  startMs: number;
  endMs: number;
}

/** Split [startMs, endMs) at every TOU period boundary (in the tariff's local time). */
export function splitByTouPeriods(startMs: number, endMs: number, tariff: TouTariff): TouSegment[] {
  const off = tzOffsetMinutes(tariff.timezone) * 60_000;
  const boundaries = [...new Set(tariff.periods.flatMap((p) => [toMin(p.from), toMin(p.to)]))].sort((a, b) => a - b);
  const segs: TouSegment[] = [];
  let cur = startMs;
  while (cur < endMs) {
    // Next boundary strictly after `cur`, in UTC ms.
    const localDayStart = Math.floor((cur + off) / DAY_MS) * DAY_MS - off;
    let next = Infinity;
    for (let d = 0; d <= 1 && next === Infinity; d++) {
      for (const b of boundaries) {
        const t = localDayStart + d * DAY_MS + b * 60_000;
        if (t > cur) { next = t; break; }
      }
    }
    const segEnd = Math.min(next, endMs);
    const p = touPeriodAt(cur, tariff);
    const last = segs[segs.length - 1];
    if (last && last.period === p.name && last.endMs === cur) last.endMs = segEnd;
    else segs.push({ period: p.name, rate: p.rate, startMs: cur, endMs: segEnd });
    cur = segEnd;
  }
  return segs;
}

export interface TouCost {
  /** kWh per period name. */
  kwhByPeriod: Record<string, Decimal>;
  /** Energy charge in Rs (no fixed charge, no levy). */
  energy: Decimal;
}

/** Energy charge for a constant `watts` load from startMs to endMs on a TOU tariff. */
export function touEnergyCost(startMs: number, endMs: number, watts: Num, tariff: TouTariff): TouCost {
  const kwhByPeriod: Record<string, Decimal> = {};
  let energy = ZERO;
  for (const s of splitByTouPeriods(startMs, endMs, tariff)) {
    const kwh = D(watts).mul(s.endMs - s.startMs).div(3_600_000).div(1000);
    kwhByPeriod[s.period] = (kwhByPeriod[s.period] ?? ZERO).plus(kwh);
    energy = energy.plus(kwh.mul(s.rate));
  }
  return { kwhByPeriod, energy };
}

export interface TouBill {
  tariffId: string;
  lines: { period: string; kwh: Decimal; rate: number; amount: Decimal }[];
  energy: Decimal;
  fixed: Decimal;
  levy: Decimal;
  total: Decimal;
}

/** Monthly D-TOU bill from kWh per period name. */
export function touBill(kwhByPeriod: Record<string, Num>, tariff: TouTariff, levy?: LevyOption): TouBill {
  const lines = tariff.periods.map((p) => {
    const kwh = D(kwhByPeriod[p.name] ?? 0);
    return { period: p.name, kwh, rate: p.rate, amount: kwh.mul(p.rate) };
  });
  const energy = lines.reduce((s, l) => s.plus(l.amount), ZERO);
  const fixed = D(tariff.fixedCharge);
  const lv = levyAmount(energy.plus(fixed), levy);
  return { tariffId: tariff.id, lines, energy, fixed, levy: lv, total: energy.plus(fixed).plus(lv) };
}
