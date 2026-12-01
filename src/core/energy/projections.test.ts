import { describe, expect, it } from "vitest";
import raw from "../../../tariffs/lk-tariffs.json";
import { parseTariffFile } from "../tariff/schema";
import { roundRs } from "../tariff/money";
import type { Session } from "../model";
import { costIn, cycleBounds, makePricer, sessionWhIn, summarizeCycle, type PricingSettings } from "./projections";

const tariffs = parseTariffFile(raw).tariffs;
const colombo = (iso: string) => Date.parse(`${iso}+05:30`);
const H = 3_600_000;
const rs = (d: { toString(): string }) => Number(roundRs(d.toString()).toFixed(2));

let nextId = 1;
const session = (startedAt: number, endedAt: number | null, avgW: number, extra: Partial<Session> = {}): Session => ({
  id: nextId++, deviceId: 1, purposeId: 1, startedAt, endedAt, avgW,
  energyWh: endedAt === null ? null : (avgW * (endedAt - startedAt)) / H, source: "manual", measured: false,
  note: null, scheduleId: null, scheduleDate: null, createdAt: 0, updatedAt: 0, ...extra,
});

const noLevy: PricingSettings = { cycleDay: 1, category: "domestic", levy: { rate: 0.025, on: false }, prorateBy30: false };
const withLevy: PricingSettings = { ...noLevy, levy: { rate: 0.025, on: true } };

describe("billing cycles", () => {
  it("calendar month by default, in Colombo time", () => {
    const { start, end } = cycleBounds(colombo("2026-11-15T10:00:00"), 1);
    expect(start).toBe(colombo("2026-11-01T00:00:00"));
    expect(end).toBe(colombo("2026-12-01T00:00:00"));
  });
  it("custom start day, including before it in the month and across a year end", () => {
    expect(cycleBounds(colombo("2026-11-20T00:00:00"), 18).start).toBe(colombo("2026-11-18T00:00:00"));
    const b = cycleBounds(colombo("2027-01-05T00:00:00"), 18);
    expect(b.start).toBe(colombo("2026-12-18T00:00:00"));
    expect(b.end).toBe(colombo("2027-01-18T00:00:00"));
  });
  it("00:10 Colombo on the 1st is already the new cycle (UTC is still the previous day)", () => {
    expect(cycleBounds(colombo("2026-12-01T00:10:00"), 1).start).toBe(colombo("2026-12-01T00:00:00"));
  });
});

describe("session energy", () => {
  it("clips to a window and to now; running timers count up to now", () => {
    const s = session(colombo("2026-11-10T23:00:00"), colombo("2026-11-11T01:00:00"), 100);
    expect(sessionWhIn(s, colombo("2026-11-11T00:00:00"), colombo("2026-11-12T00:00:00"), Infinity)).toBeCloseTo(100);
    const running = session(colombo("2026-11-11T10:00:00"), null, 60);
    expect(sessionWhIn(running, 0, Infinity, colombo("2026-11-11T10:30:00"))).toBeCloseTo(30);
  });
});

describe("Phase 2 acceptance: Laptop 65 W, 2 h with a projected cycle of 100 kWh", () => {
  // November has 30 days. At noon on 15 Nov... use midnight 16 Nov: 15 days elapsed, 15 left.
  const now = colombo("2026-11-16T00:00:00");
  const laptop = session(colombo("2026-11-15T09:00:00"), colombo("2026-11-15T11:00:00"), 65);
  // Everything else: 49.87 kWh spread over the first 15 days → cycle-to-date 50 kWh → projected 100.
  const rest = session(colombo("2026-11-01T00:00:00"), colombo("2026-11-16T00:00:00"), (49_870 / (15 * 24)));
  const sessions = [laptop, rest];

  it("projects 100 kWh", () => {
    const c = summarizeCycle(sessions, now, noLevy, tariffs);
    expect(c.ctdKwh).toBeCloseTo(50, 9);
    expect(c.projectedKwh).toBeCloseTo(100, 9);
    expect(rs(c.projectedBill.total)).toBe(2720);
  });
  it("prices the session at 0.13 kWh and Rs 3.54 (Rs 3.63 with SSCL)", () => {
    const p = makePricer(sessions, now, noLevy, tariffs).price(laptop);
    expect(p.kwh).toBeCloseTo(0.13, 12);
    expect(rs(p.avgCost)).toBe(3.54);
    expect(rs(makePricer(sessions, now, withLevy, tariffs).price(laptop).avgCost)).toBe(3.63);
  });
  it("marginal cost uses cycle-to-date when the session started", () => {
    const m = makePricer(sessions, now, noLevy, tariffs).marginal(laptop);
    // base: 'rest' up to 15 Nov 09:00 = 14.375 days of 49.87/15 per day
    expect(m.baseKwh).toBeCloseTo((49.87 / 15) * 14.375, 6);
    expect(m.crossedCliff).toBeNull();
    // 47.8 kWh is in the 31–60 block at Rs 9: 0.13 × 9
    expect(rs(m.cost)).toBe(1.17);
  });
  it("average-rate costs add up exactly to the projected bill", () => {
    // A finished cycle: projection = actual, so costs sum to the bill.
    const later = colombo("2026-12-05T00:00:00");
    const pricer = makePricer(sessions, later, noLevy, tariffs);
    const c = pricer.summaryAt(laptop.startedAt);
    const total = costIn(sessions, pricer, c.start, c.end).cost;
    expect(rs(total)).toBe(rs(c.projectedBill.total));
  });
});

describe("cliff warnings", () => {
  it("warns when the projection crosses 60 units, with the rupee impact", () => {
    const now = colombo("2026-11-16T00:00:00");
    // 40 kWh in 15 days → projected 80
    const s = session(colombo("2026-11-01T00:00:00"), now, 40_000 / 360);
    const c = summarizeCycle([s], now, noLevy, tariffs);
    expect(c.projectedKwh).toBeCloseTo(80, 6);
    expect(c.nextCliff?.cliff).toBe(60);
    expect(c.cliffAhead?.cliff).toBe(60);
    // bill(80) − bill(60) = (840 + 400 + 400) − 630 = 1010
    expect(rs(c.cliffAhead!.extra)).toBe(1010);
  });
  it("rate now is the current block rate", () => {
    const now = colombo("2026-11-16T00:00:00");
    const s = session(colombo("2026-11-01T00:00:00"), now, 20_000 / 360);
    expect(summarizeCycle([s], now, noLevy, tariffs).rateNow.toNumber()).toBe(5);
  });
});

describe("Time-of-Use cycles", () => {
  it("prices by period and adds the fixed charge", () => {
    const now = colombo("2026-11-30T23:59:59.999");
    const heater = session(colombo("2026-11-10T18:00:00"), colombo("2026-11-10T19:00:00"), 1000);
    const c = summarizeCycle([heater], colombo("2026-12-01T00:00:00"), { ...noLevy, category: "domestic_tou" }, tariffs, now);
    expect(rs(c.projectedBill.energy)).toBe(76.5);
    expect(rs(c.projectedBill.fixed)).toBe(2500);
  });
});

describe("metered cycle-to-date", () => {
  it("uses metered units for the projection when available", () => {
    const now = colombo("2026-11-16T00:00:00");
    const s = session(colombo("2026-11-01T00:00:00"), now, 10_000 / 360); // 10 kWh tracked
    const c = summarizeCycle([s], now, { ...noLevy, meteredCtd: () => 50 }, tariffs);
    expect(c.fromMeter).toBe(true);
    expect(c.trackedCtdKwh).toBeCloseTo(10, 6);
    expect(c.projectedKwh).toBeCloseTo(100, 6);
    // Average rate now reflects the metered projection: 2720 / 100
    expect(rs(c.avgRate)).toBe(27.2);
  });
});
