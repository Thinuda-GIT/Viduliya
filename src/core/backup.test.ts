import { describe, expect, it } from "vitest";
import { csvField, makeBackup, parseBackup, toCsv, type BackupData } from "./backup";

const data = (): BackupData => ({
  purposes: [{ id: 1, name: "Work", color: "#22D3EE", icon: "briefcase", isDefault: true, sortOrder: 1, archived: false }],
  devices: [{ id: 5, name: "Laptop", icon: "laptop", category: "Computing", defaultPurposeId: 1, room: null, ratedW: 65, standbyW: 0, dutyCycle: 1, source: "rated", maxSessionHours: 12, archived: false, createdAt: 1 }],
  sessions: [{ id: 9, deviceId: 5, purposeId: 1, startedAt: 0, endedAt: 7_200_000, avgW: 65, energyWh: 130, source: "manual", measured: false, note: "x", scheduleId: null, scheduleDate: null, createdAt: 1, updatedAt: 1 }],
  schedules: [], scheduleSkips: [], appRules: [], meterReadings: [], settings: { theme: "dark" },
});

describe("backup", () => {
  it("round-trips", () => {
    const b = makeBackup(data(), "0.9.0", new Date("2026-12-01T00:00:00Z"));
    expect(parseBackup(JSON.stringify(b))).toEqual(b);
  });
  it("rejects other files with a readable message", () => {
    expect(() => parseBackup("not json")).toThrow(/not valid JSON/);
    expect(() => parseBackup(JSON.stringify({ app: "Other" }))).toThrow(/isn't a valid Viduli backup/);
  });
  it("rejects dangling references", () => {
    const d = data();
    d.sessions[0].deviceId = 99;
    expect(() => parseBackup(JSON.stringify(makeBackup(d, "0.9.0")))).toThrow(/Unknown device/);
  });
  it("rejects a backup from a newer app version format", () => {
    const b = { ...makeBackup(data(), "9.0.0"), backupVersion: 2 };
    expect(() => parseBackup(JSON.stringify(b))).toThrow();
  });
});

describe("CSV", () => {
  it("quotes and escapes", () => {
    expect(csvField('He said "hi", then left')).toBe('"He said ""hi"", then left"');
    expect(csvField("line1\nline2")).toBe('"line1\nline2"');
    expect(csvField(12.5)).toBe("12.5");
    expect(csvField(null)).toBe("");
  });
  it("neutralises spreadsheet formulas", () => {
    expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvField(-5)).toBe("-5");
  });
  it("adds a BOM and CRLF rows", () => {
    expect(toCsv(["a", "b"], [[1, "විදුලි"]])).toBe("﻿a,b\r\n1,විදුලි\r\n");
  });
});
