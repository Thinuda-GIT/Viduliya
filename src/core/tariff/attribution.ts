/**
 * Cost attribution: "what did this session cost?"
 *
 * Three answers, because a banded tariff has no single "price per unit":
 *  1. Average-rate cost (default): session kWh × (projected cycle bill ÷ projected cycle kWh).
 *     Sessions priced this way add up exactly to the bill.
 *  2. Marginal cost: bill(base + session) − bill(base). Can jump at the 60/180 cliffs.
 *  3. Rate right now: the energy rate of the block the cycle is currently in (for the live meter).
 */
import { D, Decimal, Num, ZERO } from "./money";
import { bandCliffs, bill, currentBlockRate, levyFactor, rsPerHour, type BillOptions, type LevyOption } from "./engine";
import type { BandedTariff } from "./schema";

/** Projected cycle kWh = cycle-to-date kWh + daily average × days left. */
export function projectCycleKwh(cycleToDateKwh: Num, dailyAvgKwh: Num, daysLeft: Num): Decimal {
  return D(cycleToDateKwh).plus(D(dailyAvgKwh).mul(Decimal.max(D(daysLeft), 0)));
}

/** Average Rs/kWh for a projected cycle (bill ÷ kWh). Zero kWh → current block rate. */
export function averageRate(projectedKwh: Num, tariff: BandedTariff, levy?: LevyOption, opts?: BillOptions): Decimal {
  const p = D(projectedKwh);
  if (p.lte(0)) return D(currentBlockRate(0, tariff, opts)).mul(levyFactor(levy));
  return bill(p, tariff, levy, opts).total.div(p);
}

/** Average-rate cost of a session (the default figure). */
export function averageRateCost(sessionKwh: Num, projectedKwh: Num, tariff: BandedTariff, levy?: LevyOption, opts?: BillOptions): Decimal {
  return D(sessionKwh).mul(averageRate(projectedKwh, tariff, levy, opts));
}

export interface MarginalCost {
  cost: Decimal;
  before: Decimal;
  after: Decimal;
  /** Set when the session pushed the cycle across a band limit (e.g. 60 or 180). */
  crossedCliff: number | null;
}

/** Marginal cost: bill(base + session) − bill(base). */
export function marginalCost(baseKwh: Num, sessionKwh: Num, tariff: BandedTariff, levy?: LevyOption, opts?: BillOptions): MarginalCost {
  const base = D(baseKwh);
  const after = base.plus(sessionKwh);
  const b0 = bill(base, tariff, levy, opts).total;
  const b1 = bill(after, tariff, levy, opts).total;
  const cliff = bandCliffs(tariff, opts?.limitScale ?? 1).find((c) => base.lte(c) && after.gt(c)) ?? null;
  return { cost: b1.minus(b0), before: b0, after: b1, crossedCliff: cliff };
}

/** Plain-language explanation of a cliff jump, for the UI. */
export function explainCliff(m: MarginalCost, sessionKwh: Num, fmtRs: (v: Num) => string): string | null {
  if (m.crossedCliff === null) return null;
  return (
    `This session took the month past ${m.crossedCliff} units. Above ${m.crossedCliff} units, every unit in the ` +
    `month is charged at a higher rate and the fixed charge goes up, so using ${D(sessionKwh).toDecimalPlaces(3)} kWh ` +
    `raised the bill from ${fmtRs(m.before)} to ${fmtRs(m.after)}.`
  );
}

/** Rs/hour for the live meter at the current block rate. */
export function liveRsPerHour(watts: Num, cycleToDateKwh: Num, tariff: BandedTariff, levy?: LevyOption, opts?: BillOptions): Decimal {
  return rsPerHour(watts, currentBlockRate(cycleToDateKwh, tariff, opts), levy);
}

/** Units left until the next band limit, or null if already above the last one. */
export function unitsToNextCliff(cycleKwh: Num, tariff: BandedTariff, limitScale: Num = 1): { cliff: number; units: Decimal } | null {
  const u = D(cycleKwh);
  const c = bandCliffs(tariff, limitScale).find((x) => u.lte(x));
  return c === undefined ? null : { cliff: c, units: D(c).minus(u) };
}

export { ZERO };
