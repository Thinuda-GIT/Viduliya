/**
 * Section 4.5 acceptance tests plus engine edge cases.
 * Amounts exclude SSCL unless stated.
 */
import { describe, expect, it } from "vitest";
import raw from "../../../tariffs/lk-tariffs.json";
import { BILL_CASES, runAcceptance } from "./acceptance";
import { averageRateCost, explainCliff, marginalCost, projectCycleKwh, unitsToNextCliff, liveRsPerHour } from "./attribution";
import {
  bill, billCycle, blockMarks, currentBlockRate, localMidnightMs, splitByTouPeriods, tariffInForce,
  touBill, touEnergyCost, touPeriodAt,
} from "./engine";
import { D, formatRs, roundRs } from "./money";
import { parseTariffFile, type BandedTariff, type TariffFile, type TouTariff } from "./schema";

const file = parseTariffFile(raw);
const domestic = file.tariffs.find((t) => t.id === "lk-domestic-2026-05-11") as BandedTariff;
const tou = file.tariffs.find((t) => t.type === "time_of_use") as TouTariff;
const SSCL = { rate: file.levies[0].rate, on: true };
const rs = (v: { toFixed: (n: number) => string }) => Number(roundRs(v.toFixed(10)).toFixed(2));

/** Epoch ms for a Colombo wall-clock time. */
const colombo = (iso: string) => Date.parse(`${iso}+05:30`);

describe("tariff file", () => {
  it("validates against the zod schema", () => {
    expect(file.tariffs).toHaveLength(2);
  });
  it("rejects a malformed file", () => {
    const bad = structuredClone(raw) as Record<string, unknown>;
    (bad.tariffs as Record<string, unknown>[])[0].type = "flat";
    expect(() => parseTariffFile(bad)).toThrow();
  });
  it("rejects a band list without an unbounded last band", () => {
    const bad = structuredClone(raw) as unknown as TariffFile;
    (bad.tariffs[0] as BandedTariff).bands[2].maxMonthlyKwh = 999;
    expect(() => parseTariffFile(bad)).toThrow(/unbounded/);
  });
  it("passes the runtime acceptance check", () => {
    expect(runAcceptance(file)).toEqual([]);
  });
  it("runtime acceptance catches a wrong rate", () => {
    const bad = structuredClone(file);
    (bad.tariffs[0] as BandedTariff).bands[1].blocks[2].rate = 29;
    expect(runAcceptance(bad).length).toBeGreaterThan(0);
  });
});

describe("4.5 monthly bill table", () => {
  it.each(BILL_CASES)("%d units → energy %d, fixed %d, bill %d", (units, energy, fixed, total) => {
    const b = bill(units, domestic);
    expect(rs(b.energy)).toBe(energy);
    expect(rs(b.fixed)).toBe(fixed);
    expect(rs(b.total)).toBe(total);
    expect(rs(b.levy)).toBe(0);
  });

  it("SSCL: 180 units → Rs 6,584.62", () => {
    expect(rs(bill(180, domestic, SSCL).total)).toBe(6584.62);
  });

  it("itemises lines that sum to the energy charge", () => {
    const b = bill(150, domestic);
    const sum = b.lines.reduce((s, l) => s.plus(l.amount), D(0));
    expect(sum.eq(b.energy)).toBe(true);
    expect(b.lines.map((l) => l.kwh.toNumber())).toEqual([60, 30, 30, 30]);
  });

  it("handles zero and fractional units", () => {
    expect(rs(bill(0, domestic).total)).toBe(80);
    expect(rs(bill(30.5, domestic).energy)).toBe(154.5);
  });
});

describe("4.4 attribution", () => {
  const sessionKwh = (65 * 2) / 1000; // 65 W × 2 h

  it("laptop 65 W × 2 h = 0.13 kWh", () => {
    expect(sessionKwh).toBe(0.13);
  });
  it("average-rate cost at projected 100 kWh: Rs 3.54 / Rs 3.63 with SSCL", () => {
    expect(rs(averageRateCost(sessionKwh, 100, domestic))).toBe(3.54);
    expect(rs(averageRateCost(sessionKwh, 100, domestic, SSCL))).toBe(3.63);
  });
  it("marginal cost at base 100 kWh: Rs 3.64 / Rs 3.73 with SSCL", () => {
    expect(rs(marginalCost(100, sessionKwh, domestic).cost)).toBe(3.64);
    expect(rs(marginalCost(100, sessionKwh, domestic, SSCL).cost)).toBe(3.73);
    expect(marginalCost(100, sessionKwh, domestic).crossedCliff).toBeNull();
  });
  it("cliff: base 179.9 + 0.2 kWh → Rs 1,944.40 (6,415.60 → 8,360.00), explained", () => {
    const m = marginalCost(179.9, 0.2, domestic);
    expect(rs(m.before)).toBe(6415.6);
    expect(rs(m.after)).toBe(8360);
    expect(rs(m.cost)).toBe(1944.4);
    expect(m.crossedCliff).toBe(180);
    const text = explainCliff(m, 0.2, formatRs);
    expect(text).toContain("180 units");
    expect(text).toContain("Rs 6,415.60");
    expect(text).toContain("Rs 8,360.00");
  });
  it("projects cycle kWh", () => {
    expect(projectCycleKwh(40, 2, 30).toNumber()).toBe(100);
    expect(projectCycleKwh(40, 2, -1).toNumber()).toBe(40);
  });
  it("live Rs/hour uses the current block rate grossed up for SSCL", () => {
    // 100 units → 91–120 block at Rs 28; 1000 W for 1 h = 1 kWh → 28 ÷ 0.975
    expect(rs(liveRsPerHour(1000, 100, domestic, SSCL))).toBe(28.72);
    expect(currentBlockRate(10, domestic)).toBe(5);
    expect(currentBlockRate(200, domestic)).toBe(100);
  });
  it("units to next cliff", () => {
    expect(unitsToNextCliff(50, domestic)).toEqual({ cliff: 60, units: D(10) });
    expect(unitsToNextCliff(170, domestic)?.cliff).toBe(180);
    expect(unitsToNextCliff(200, domestic)).toBeNull();
    expect(blockMarks(domestic)).toEqual([30, 60, 90, 120, 180]);
  });
});

describe("Time-of-Use", () => {
  it("D-TOU: 1,000 W heater 18:00–19:00 Colombo → Rs 76.50 energy", () => {
    const c = touEnergyCost(colombo("2026-12-01T18:00:00"), colombo("2026-12-01T19:00:00"), 1000, tou);
    expect(rs(c.energy)).toBe(76.5);
    expect(c.kwhByPeriod.Day.toNumber()).toBe(0.5);
    expect(c.kwhByPeriod.Peak.toNumber()).toBe(0.5);
  });
  it("finds periods including the one that wraps midnight", () => {
    expect(touPeriodAt(colombo("2026-12-01T05:29:00"), tou).name).toBe("Off-peak");
    expect(touPeriodAt(colombo("2026-12-01T05:30:00"), tou).name).toBe("Day");
    expect(touPeriodAt(colombo("2026-12-01T22:30:00"), tou).name).toBe("Off-peak");
    expect(touPeriodAt(colombo("2026-12-01T00:00:00"), tou).name).toBe("Off-peak");
  });
  it("splits an overnight session at every boundary", () => {
    const segs = splitByTouPeriods(colombo("2026-12-01T17:00:00"), colombo("2026-12-02T07:00:00"), tou);
    expect(segs.map((s) => s.period)).toEqual(["Day", "Peak", "Off-peak", "Day"]);
    const total = segs.reduce((s, x) => s + (x.endMs - x.startMs), 0);
    expect(total).toBe(14 * 3_600_000);
  });
  it("monthly D-TOU bill adds the fixed charge", () => {
    const b = touBill({ Day: 100, Peak: 20, "Off-peak": 50 }, tou);
    expect(rs(b.energy)).toBe(100 * 47 + 20 * 106 + 50 * 33);
    expect(rs(b.fixed)).toBe(2500);
  });
});

describe("tariff versions and cycles", () => {
  it("selects the version in force by Colombo date", () => {
    expect(tariffInForce(file.tariffs, "domestic", colombo("2026-12-01T12:00:00"))?.id).toBe("lk-domestic-2026-05-11");
    expect(tariffInForce(file.tariffs, "domestic", colombo("2026-05-10T23:59:00"))).toBeUndefined();
    expect(tariffInForce(file.tariffs, "domestic", colombo("2026-05-11T00:00:00"))).toBeDefined();
  });
  it("a cycle without a tariff change equals the plain bill", () => {
    const c = billCycle(100, localMidnightMs("2026-11-01"), localMidnightMs("2026-12-01"), file.tariffs, "domestic", SSCL);
    expect(c.parts).toHaveLength(1);
    expect(rs(c.total)).toBe(rs(bill(100, domestic, SSCL).total));
  });
  it("splits a cycle that spans a tariff change and pro-rates by days", () => {
    const tariffs = structuredClone(file.tariffs);
    const old = structuredClone(domestic);
    old.id = "old";
    old.effectiveFrom = "2026-01-01";
    old.effectiveTo = "2026-05-10";
    old.bands.forEach((b) => b.blocks.forEach((k) => (k.rate = k.rate * 2)));
    tariffs.push(old);
    // 1 May – 21 May: 10 days old tariff, 10 days new.
    const c = billCycle(40, localMidnightMs("2026-05-01"), localMidnightMs("2026-05-21"), tariffs, "domestic");
    expect(c.parts.map((p) => p.tariff.id)).toEqual(["old", "lk-domestic-2026-05-11"]);
    expect(c.parts.map((p) => p.fraction.toNumber())).toEqual([0.5, 0.5]);
    // Each half: 20 units with limits halved (15/30) → 15×5 + 5×9 = 120 at new rates, 240 at old.
    expect(rs(c.energy)).toBe(360);
    // Fixed 210 pro-rated by half in each part.
    expect(rs(c.fixed)).toBe(210);
  });
  it("pro-rates block limits by cycle days ÷ 30 when enabled", () => {
    // 15-day cycle: limits halved, so 31 units is above the scaled 30 → band 2.
    const c = billCycle(31, localMidnightMs("2026-11-01"), localMidnightMs("2026-11-16"), file.tariffs, "domestic", undefined, true);
    expect(c.parts[0].bill.bandIndex).toBe(1);
  });
});
