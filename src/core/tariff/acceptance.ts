/**
 * The section 4.5 acceptance cases, as data.
 *
 * Used by the unit tests AND at runtime to vet a remotely fetched tariff file before it is
 * accepted: if a remote copy for the same tariff version disagrees with these, it is rejected.
 * When PUCSL changes rates, update these figures together with the JSON (docs/TARIFF-UPDATE.md).
 */
import { bill, type LevyOption } from "./engine";
import { roundRs } from "./money";
import type { BandedTariff, TariffFile } from "./schema";

/** The tariff version these cases describe. */
export const ACCEPTANCE_TARIFF_ID = "lk-domestic-2026-05-11";

/** [units, energy Rs, fixed Rs, bill Rs] excluding SSCL. */
export const BILL_CASES: readonly [number, number, number, number][] = [
  [30, 150.0, 80, 230.0],
  [31, 159.0, 210, 369.0],
  [60, 420.0, 210, 630.0],
  [61, 860.0, 400, 1260.0],
  [90, 1440.0, 400, 1840.0],
  [100, 1720.0, 1000, 2720.0],
  [120, 2280.0, 1000, 3280.0],
  [150, 3600.0, 1500, 5100.0],
  [180, 4920.0, 1500, 6420.0],
  [181, 5950.0, 2500, 8450.0],
  [200, 7850.0, 2500, 10350.0],
];

/** [units, bill Rs] including SSCL. */
export const SSCL_CASES: readonly [number, number][] = [[180, 6584.62]];

/**
 * Check a tariff file against the acceptance cases. Returns a list of failures (empty = pass).
 * Files that don't contain the acceptance tariff version pass vacuously (a new version is
 * checked by its own tests in the repo before it is published).
 */
export function runAcceptance(file: TariffFile): string[] {
  const t = file.tariffs.find((x) => x.id === ACCEPTANCE_TARIFF_ID);
  if (!t) return [];
  if (t.type !== "banded_block") return [`${ACCEPTANCE_TARIFF_ID} is not a banded_block tariff`];
  const sscl = file.levies.find((l) => l.id === "sscl");
  const levy: LevyOption = { rate: sscl?.rate ?? 0, on: true };
  const fails: string[] = [];
  for (const [u, e, f, total] of BILL_CASES) {
    const b = bill(u, t as BandedTariff);
    if (!roundRs(b.energy).eq(e) || !roundRs(b.fixed).eq(f) || !roundRs(b.total).eq(total)) {
      fails.push(`${u} units: expected ${e}/${f}/${total}, got ${b.energy}/${b.fixed}/${b.total}`);
    }
  }
  for (const [u, total] of SSCL_CASES) {
    const b = bill(u, t as BandedTariff, levy);
    if (!roundRs(b.total).eq(total)) fails.push(`${u} units with SSCL: expected ${total}, got ${roundRs(b.total)}`);
  }
  return fails;
}
