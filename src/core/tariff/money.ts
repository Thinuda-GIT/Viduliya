/**
 * Money helpers. All money math uses decimal.js so that rupee amounts are exact;
 * rounding to Rs 0.01 happens only for display (and when comparing to published figures).
 */
import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type Num = Decimal.Value;

export const ZERO = new Decimal(0);

/** Convert any numeric input to a Decimal. */
export const D = (v: Num): Decimal => new Decimal(v);

/** Round to whole cents (Rs 0.01), half-up. */
export const roundRs = (v: Num): Decimal => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

const rsFormatter = new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "Rs 1,234.56" (negative: "−Rs 12.00"). Display only. */
export function formatRs(v: Num): string {
  const r = roundRs(v);
  const s = rsFormatter.format(r.abs().toNumber());
  return r.isNeg() ? `−Rs ${s}` : `Rs ${s}`;
}

/** kWh with 2–3 decimals: 3 decimals below 10 kWh, otherwise 2. */
export function formatKwh(v: Num, withUnit = true): string {
  const d = D(v);
  const dp = d.abs().lt(10) ? 3 : 2;
  const s = new Intl.NumberFormat("en-LK", { minimumFractionDigits: dp, maximumFractionDigits: dp }).format(d.toNumber());
  return withUnit ? `${s} kWh` : s;
}

/** "12.5 units" — bills say units, and 1 unit = 1 kWh. */
export function formatUnits(v: Num): string {
  const n = D(v).toDecimalPlaces(2).toNumber();
  return `${new Intl.NumberFormat("en-LK", { maximumFractionDigits: 2 }).format(n)} ${n === 1 ? "unit" : "units"}`;
}
