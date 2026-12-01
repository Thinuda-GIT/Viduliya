import { describe, expect, it } from "vitest";
import { integrateWh, kwhFor, segmentWh } from "./integration";

describe("energy integration", () => {
  it("trapezoid between two samples", () => {
    // 40 W → 60 W over 2 s = 50 W × 2 s = 100 J = 0.02778 Wh
    expect(segmentWh({ ts: 0, watts: 40 }, { ts: 2000, watts: 60 })).toBeCloseTo(100 / 3600, 10);
  });
  it("sleep gap: samples 10 minutes apart add 0 Wh", () => {
    expect(integrateWh([{ ts: 0, watts: 50 }, { ts: 600_000, watts: 50 }])).toBe(0);
  });
  it("one hour of 2 s samples at 60 W ≈ 60 Wh, with a gap excluded", () => {
    const s = [];
    for (let t = 0; t <= 3_600_000; t += 2000) s.push({ ts: t, watts: 60 });
    expect(integrateWh(s)).toBeCloseTo(60, 6);
    // Shift the second half by 10 minutes: the gap adds nothing, the rest still counts.
    const gapped = s.map((x) => (x.ts > 1_800_000 ? { ...x, ts: x.ts + 600_000 } : x));
    expect(integrateWh(gapped)).toBeCloseTo(60 - (2000 / 3_600_000) * 60, 6);
  });
  it("ignores out-of-order samples", () => {
    expect(segmentWh({ ts: 5000, watts: 10 }, { ts: 1000, watts: 10 })).toBe(0);
  });
  it("kWh for a constant load", () => {
    expect(kwhFor(65, 2)).toBe(0.13);
  });
});
