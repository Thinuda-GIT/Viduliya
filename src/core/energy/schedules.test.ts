import { describe, expect, it } from "vitest";
import type { Device, Schedule } from "../model";
import { matchByName, parseQuickAdd } from "./quickadd";
import { describeSchedule, formatRrule, parseRrule, planScheduleSessions } from "./schedules";

const colombo = (iso: string) => Date.parse(`${iso}+05:30`);

const device = (over: Partial<Device> = {}): Device => ({
  id: 1, name: "Ceiling fan", icon: "fan", category: "Cooling", defaultPurposeId: 7, room: null, ratedW: 70,
  standbyW: 0, dutyCycle: 1, source: "rated", maxSessionHours: 12, archived: false, createdAt: 0, ...over,
});
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: 5, deviceId: 1, purposeId: 7, rrule: "FREQ=DAILY", startTime: "22:00", durationMin: 480, dutyCycle: null,
  active: true, startsOn: "2026-11-10", ...over,
});

describe("rrule", () => {
  it("round-trips daily and weekly rules", () => {
    expect(parseRrule("FREQ=DAILY")).toEqual({ freq: "DAILY" });
    const w = parseRrule("FREQ=WEEKLY;BYDAY=MO,WE,FR");
    expect(w).toEqual({ freq: "WEEKLY", days: [1, 3, 5] });
    expect(formatRrule(w)).toBe("FREQ=WEEKLY;BYDAY=MO,WE,FR");
    expect(() => parseRrule("FREQ=HOURLY")).toThrow();
  });
  it("describes schedules", () => {
    expect(describeSchedule(schedule())).toBe("Daily · 22:00 for 8 h");
    expect(describeSchedule(schedule({ startTime: "00:00", durationMin: 1440 }))).toBe("Daily · all day");
    expect(describeSchedule(schedule({ rrule: "FREQ=WEEKLY;BYDAY=SA", durationMin: 30 }))).toBe("Sat · 22:00 for 30 min");
  });
});

describe("schedule generation", () => {
  const now = colombo("2026-11-12T23:00:00");

  it("fan 22:00–06:00 daily generates one session per started night, overnight included", () => {
    const plan = planScheduleSessions([schedule()], [device()], new Set(), now);
    expect(plan.map((p) => p.scheduleDate)).toEqual(["2026-11-10", "2026-11-11", "2026-11-12"]);
    expect(plan[0].startedAt).toBe(colombo("2026-11-10T22:00:00"));
    expect(plan[0].endedAt).toBe(colombo("2026-11-11T06:00:00"));
    expect(plan[0].energyWh).toBe(560);
    expect(plan.every((p) => p.source === "schedule" && !p.measured)).toBe(true);
  });
  it("is idempotent and respects skipped days", () => {
    const plan = planScheduleSessions([schedule()], [device()], new Set(["5|2026-11-10", "5|2026-11-11"]), now);
    expect(plan.map((p) => p.scheduleDate)).toEqual(["2026-11-12"]);
  });
  it("does not generate occurrences that have not started", () => {
    const plan = planScheduleSessions([schedule()], [device()], new Set(), colombo("2026-11-12T21:59:00"));
    expect(plan.map((p) => p.scheduleDate)).toEqual(["2026-11-10", "2026-11-11"]);
  });
  it("fridge 24/7 uses the duty cycle; weekly rules pick the right days", () => {
    const fridge = device({ id: 2, ratedW: 175, dutyCycle: 0.4 });
    const plan = planScheduleSessions([schedule({ id: 6, deviceId: 2, startTime: "00:00", durationMin: 1440 })], [fridge], new Set(), now);
    expect(plan[0].avgW).toBe(70);
    expect(plan[0].energyWh).toBe(1680);
    // 2026-11-10 is a Tuesday
    const weekly = planScheduleSessions([schedule({ rrule: "FREQ=WEEKLY;BYDAY=TU" })], [device()], new Set(), now);
    expect(weekly.map((p) => p.scheduleDate)).toEqual(["2026-11-10"]);
  });
  it("skips inactive schedules and archived devices", () => {
    expect(planScheduleSessions([schedule({ active: false })], [device()], new Set(), now)).toEqual([]);
    expect(planScheduleSessions([schedule()], [device({ archived: true })], new Set(), now)).toEqual([]);
  });
});

describe("quick add", () => {
  it.each([
    ["Laptop 2h", "Laptop", 120],
    ["laptop 2 h", "laptop", 120],
    ["Ceiling fan 30 min", "Ceiling fan", 30],
    ["AC 1h30m", "AC", 90],
    ["AC 1h 30m", "AC", 90],
    ["AC 1h30", "AC", 90],
    ["kettle for 0.1 hours", "kettle", 6],
  ])("%s", (text, query, minutes) => {
    expect(parseQuickAdd(text)).toEqual({ query, minutes });
  });
  it("rejects input without a device or a duration", () => {
    expect(parseQuickAdd("Laptop")).toBeNull();
    expect(parseQuickAdd("2h")).toBeNull();
    expect(parseQuickAdd("Laptop 0h")).toBeNull();
  });
  it("matches device names", () => {
    const items = [{ name: "Laptop" }, { name: "Ceiling fan" }, { name: "Air conditioner, 12,000 BTU inverter" }];
    expect(matchByName("lap", items)?.name).toBe("Laptop");
    expect(matchByName("fan", items)?.name).toBe("Ceiling fan");
    expect(matchByName("air", items)?.name).toBe("Air conditioner, 12,000 BTU inverter");
    expect(matchByName("toaster", items)).toBeNull();
  });
});
