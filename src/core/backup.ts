/**
 * Backup format (one versioned JSON file with everything) and CSV export of sessions.
 * Money is not in the backup: it is derived from energy and tariffs on restore.
 */
import { z } from "zod";
import type { AppRule, Device, MeterReading, Purpose, Schedule, Session } from "./model";

export const BACKUP_VERSION = 1;

export interface BackupData {
  purposes: Purpose[];
  devices: Device[];
  sessions: Session[];
  schedules: Schedule[];
  /** "scheduleId|YYYY-MM-DD" days that were skipped. */
  scheduleSkips: string[];
  appRules: AppRule[];
  meterReadings: MeterReading[];
  settings: Record<string, unknown>;
}

export interface Backup {
  app: "Viduli";
  backupVersion: number;
  exportedAt: string;
  appVersion: string;
  data: BackupData;
}

const id = z.number().int();
const ms = z.number();
const purpose = z.object({ id, name: z.string(), color: z.string(), icon: z.string(), isDefault: z.boolean(), sortOrder: z.number(), archived: z.boolean() });
const device = z.object({
  id, name: z.string(), icon: z.string(), category: z.string(), defaultPurposeId: id.nullable(), room: z.string().nullable(),
  ratedW: z.number(), standbyW: z.number(), dutyCycle: z.number().min(0).max(1), source: z.enum(["rated", "this_pc", "smart_plug"]),
  maxSessionHours: z.number(), archived: z.boolean(), createdAt: ms,
});
const session = z.object({
  id, deviceId: id, purposeId: id, startedAt: ms, endedAt: ms.nullable(), avgW: z.number(), energyWh: z.number().nullable(),
  source: z.enum(["timer", "manual", "schedule", "pc_monitor", "plug"]), measured: z.boolean(), note: z.string().nullable(),
  scheduleId: id.nullable(), scheduleDate: z.string().nullable(), createdAt: ms, updatedAt: ms,
});
const schedule = z.object({
  id, deviceId: id, purposeId: id, rrule: z.string(), startTime: z.string(), durationMin: z.number(), dutyCycle: z.number().nullable(),
  active: z.boolean(), startsOn: z.string(),
});

export const backupSchema = z.object({
  app: z.literal("Viduli"),
  backupVersion: z.number().int().min(1).max(BACKUP_VERSION),
  exportedAt: z.string(),
  appVersion: z.string(),
  data: z.object({
    purposes: z.array(purpose).min(1),
    devices: z.array(device),
    sessions: z.array(session),
    schedules: z.array(schedule),
    scheduleSkips: z.array(z.string()),
    appRules: z.array(z.object({ id, processName: z.string(), purposeId: id })),
    meterReadings: z.array(z.object({ id, readAt: ms, readingKwh: z.number(), note: z.string().nullable() })),
    settings: z.record(z.string(), z.unknown()),
  }),
}).superRefine((b, ctx) => {
  // Every reference must point at something in the file.
  const pIds = new Set(b.data.purposes.map((p) => p.id));
  const dIds = new Set(b.data.devices.map((d) => d.id));
  const sIds = new Set(b.data.schedules.map((s) => s.id));
  b.data.sessions.forEach((s, i) => {
    if (!dIds.has(s.deviceId) || !pIds.has(s.purposeId)) ctx.addIssue({ code: "custom", path: ["data", "sessions", i], message: "Unknown device or purpose" });
    if (s.scheduleId !== null && !sIds.has(s.scheduleId)) ctx.addIssue({ code: "custom", path: ["data", "sessions", i], message: "Unknown schedule" });
  });
  b.data.schedules.forEach((s, i) => {
    if (!dIds.has(s.deviceId) || !pIds.has(s.purposeId)) ctx.addIssue({ code: "custom", path: ["data", "schedules", i], message: "Unknown device or purpose" });
  });
});

export function makeBackup(data: BackupData, appVersion: string, now = new Date()): Backup {
  return { app: "Viduli", backupVersion: BACKUP_VERSION, exportedAt: now.toISOString(), appVersion, data };
}

/** Parse and validate a backup file. Throws with a readable message. */
export function parseBackup(text: string): Backup {
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error("This file isn't a Viduli backup (not valid JSON)."); }
  const r = backupSchema.safeParse(json);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new Error(`This file isn't a valid Viduli backup (${first.path.join(".")}: ${first.message}).`);
  }
  return r.data as Backup;
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

/** RFC 4180 field: quote when needed, double inner quotes; guard against formula injection. */
export function csvField(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  // BOM so Excel opens Sinhala/Tamil text as UTF-8.
  return "﻿" + [header, ...rows].map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
}
