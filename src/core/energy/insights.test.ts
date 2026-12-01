import { describe, expect, it } from "vitest";
import type { Device, MeterReading, PcMinute, Purpose, Session } from "../model";
import { D } from "../tariff/money";
import { datesBetween, heatmap, meteredCycleToDate, meteredForCycle, purposeForMinute, tips } from "./insights";

const colombo = (iso: string) => Date.parse(`${iso}+05:30`);
const purposes = [
  { id: 1, name: "Work", isDefault: true }, { id: 12, name: "Idle", isDefault: true }, { id: 13, name: "Other", isDefault: true },
] as Purpose[];
const minute = (o: Partial<PcMinute> = {}): PcMinute => ({
  minuteTs: 0, energyWh: 1, avgW: 60, source: "estimated", onBattery: false, processName: null, idle: false, ...o,
});
const reading = (iso: string, kwh: number, id = Math.random()): MeterReading => ({ id, readAt: colombo(iso), readingKwh: kwh, note: null });
const session = (a: number, b: number | null, w: number): Session => ({
  id: 1, deviceId: 1, purposeId: 1, startedAt: a, endedAt: b, avgW: w, energyWh: null, source: "manual", measured: false,
  note: null, scheduleId: null, scheduleDate: null, createdAt: 0, updatedAt: 0,
});

describe("PC minute purpose", () => {
  const rules = [{ id: 1, processName: "code.exe", purposeId: 1 }];
  it("uses the app rule, case-insensitively", () => {
    expect(purposeForMinute(minute({ processName: "Code.EXE" }), rules, purposes, 13)).toBe(1);
  });
  it("idle wins over the app", () => {
    expect(purposeForMinute(minute({ processName: "code.exe", idle: true }), rules, purposes, 13)).toBe(12);
  });
  it("falls back to the device purpose", () => {
    expect(purposeForMinute(minute({ processName: "unknown.exe" }), rules, purposes, 13)).toBe(13);
    expect(purposeForMinute(minute(), rules, purposes, 13)).toBe(13);
  });
});

describe("tracked vs metered", () => {
  const start = colombo("2026-11-01T00:00:00");
  const end = colombo("2026-12-01T00:00:00");
  it("uses the last reading before the cycle as the base", () => {
    const m = meteredForCycle([reading("2026-10-31T20:00:00", 1000), reading("2026-11-10T08:00:00", 1040), reading("2026-11-20T08:00:00", 1090)], start, end);
    expect(m).toMatchObject({ kwh: 90, fullCycle: true });
  });
  it("partial cycle when there is no earlier reading", () => {
    const m = meteredForCycle([reading("2026-11-10T08:00:00", 1040), reading("2026-11-20T08:00:00", 1090)], start, end);
    expect(m).toMatchObject({ kwh: 50, fullCycle: false });
  });
  it("needs two readings", () => {
    expect(meteredForCycle([reading("2026-11-10T08:00:00", 1040)], start, end)).toBeNull();
  });
  it("cycle-to-date = metered + tracked since the last reading", () => {
    const readings = [reading("2026-10-31T20:00:00", 1000), reading("2026-11-20T00:00:00", 1090)];
    const s = [session(colombo("2026-11-20T00:00:00"), colombo("2026-11-20T10:00:00"), 100)]; // 1 kWh after the reading
    expect(meteredCycleToDate(readings, s, start, end, colombo("2026-11-21T00:00:00"))).toBeCloseTo(91, 9);
    expect(meteredCycleToDate(readings.slice(1), s, start, end, colombo("2026-11-21T00:00:00"))).toBeNull();
  });
});

describe("series", () => {
  it("lists local dates", () => {
    expect(datesBetween(colombo("2026-11-29T10:00:00"), colombo("2026-12-02T00:00:00"))).toEqual(["2026-11-29", "2026-11-30", "2026-12-01"]);
  });
  it("heatmap splits by Colombo hour and weekday", () => {
    // Tue 10 Nov 2026, 22:30–00:30 at 1000 W
    const g = heatmap([session(colombo("2026-11-10T22:30:00"), colombo("2026-11-11T00:30:00"), 1000)], 0, Infinity, Infinity);
    expect(g[2][22]).toBeCloseTo(0.5);
    expect(g[2][23]).toBeCloseTo(1);
    expect(g[3][0]).toBeCloseTo(0.5);
  });
});

describe("tips", () => {
  const devices = [{ id: 1, name: "Instant shower heater", category: "Water heating" }, { id: 2, name: "Fridge", category: "Kitchen" }] as Device[];
  it("names the biggest device share", () => {
    const t = tips({ byDevice: [{ key: 1, kwh: 10, cost: D(410) }, { key: 2, kwh: 5, cost: D(590) }].reverse(), devices, totalCost: D(1000), projectedKwh: 50, nextCliff: { cliff: 60, units: 30 }, untrackedKwh: null, meteredKwh: null });
    expect(t[0]).toBe("Your fridge is 59% of the cost in this period.");
    expect(t.some((x) => x.includes("shower heaters"))).toBe(true);
  });
  it("warns about a cliff and an untracked gap", () => {
    const t = tips({ byDevice: [], devices, totalCost: D(0), projectedKwh: 70, nextCliff: { cliff: 60, units: 10 }, untrackedKwh: 40, meteredKwh: 100 });
    expect(t).toHaveLength(2);
    expect(t[0]).toContain("pass 60 units");
    expect(t[1]).toContain("40%");
  });
});
