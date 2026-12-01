import { describe, expect, it } from "vitest";
import raw from "../../../tariffs/lk-tariffs.json";
import { changedVersions, vetTariffFile } from "./remote";
import { parseTariffFile, type BandedTariff } from "./schema";

const bundled = parseTariffFile(raw);
const clone = () => structuredClone(raw) as unknown as typeof bundled;

describe("remote tariff vetting", () => {
  it("accepts an identical file", () => {
    expect(vetTariffFile(clone(), bundled).ok).toBe(true);
  });

  it("accepts a newer file with an added version and reports it as changed", () => {
    const f = clone();
    f.updatedAt = "2027-01-20";
    const next = structuredClone(f.tariffs[0]) as BandedTariff;
    next.id = "lk-domestic-2027-02-01";
    next.effectiveFrom = "2027-02-01";
    (f.tariffs[0] as BandedTariff).effectiveTo = "2027-01-31";
    f.tariffs.push(next);
    const v = vetTariffFile(f, bundled);
    expect(v.ok).toBe(true);
    if (v.ok) expect(changedVersions(bundled, v.file).map((t) => t.id)).toEqual(["lk-domestic-2026-05-11", "lk-domestic-2027-02-01"]);
  });

  it("rejects malformed JSON", () => {
    const v = vetTariffFile({ hello: "world" }, bundled);
    expect(v.ok).toBe(false);
  });

  it("rejects a file that breaks the acceptance figures", () => {
    const f = clone();
    (f.tariffs[0] as BandedTariff).bands[2].blocks[1].rate = 90;
    const v = vetTariffFile(f, bundled);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors[0]).toContain("181 units");
  });

  it("rejects an older file, a missing version and a moved effective date", () => {
    const older = clone();
    older.updatedAt = "2026-01-01";
    expect(vetTariffFile(older, bundled).ok).toBe(false);

    const missing = clone();
    missing.tariffs = missing.tariffs.slice(0, 1);
    expect(vetTariffFile(missing, bundled).ok).toBe(false);

    const moved = clone();
    moved.tariffs[1].effectiveFrom = "2026-06-01";
    expect(vetTariffFile(moved, bundled).ok).toBe(false);
  });
});
