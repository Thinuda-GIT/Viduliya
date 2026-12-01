/**
 * Runs both repository implementations through the same scenario. SqliteRepo runs against
 * Node's built-in SQLite with the real migration files, so the SQL the desktop app uses is
 * exercised here too.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { NewDevice } from "@/core/model";
import { planScheduleSessions } from "@/core/energy/schedules";
import { MemoryRepo, SqliteRepo, type Repo, type SqlDb } from "./repo";

function sqliteDb(): SqlDb {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of ["0001_init.sql", "0002_schedule_links.sql", "0003_app_rules.sql"]) {
    db.exec(readFileSync(new URL(`../../src-tauri/migrations/${f}`, import.meta.url), "utf8"));
  }
  // tauri-plugin-sql uses $1, $2 …; SQLite understands the same as ?1, ?2 …
  const q = (sql: string) => sql.replace(/\$(\d+)/g, "?$1");
  const norm = (args: unknown[] = []) => args.map((a) => (a === undefined ? null : a)) as (string | number | null)[];
  return {
    async execute(sql, args) {
      const r = db.prepare(q(sql)).run(...norm(args));
      return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
    },
    async select<T>(sql: string, args?: unknown[]) {
      return db.prepare(q(sql)).all(...norm(args)) as T;
    },
  };
}

const laptop: NewDevice = {
  name: "Laptop", icon: "laptop", category: "Computing", defaultPurposeId: 1, room: null, ratedW: 65, standbyW: 0,
  dutyCycle: 1, source: "rated", maxSessionHours: 12,
};

function scenario(name: string, make: () => Repo) {
  describe(name, () => {
    it("seeds 13 default purposes", async () => {
      const r = make();
      const p = await r.listPurposes();
      expect(p).toHaveLength(13);
      expect(p[0]).toMatchObject({ name: "Work", isDefault: true, archived: false });
    });

    it("devices: create, patch, archive", async () => {
      const r = make();
      const id = await r.createDevice(laptop);
      await r.updateDevice(id, { ratedW: 60, archived: true });
      const [d] = await r.listDevices();
      expect(d).toMatchObject({ id, name: "Laptop", ratedW: 60, archived: true, dutyCycle: 1 });
    });

    it("sessions: running timer, stop, query by overlap, retag, delete", async () => {
      const r = make();
      const dev = await r.createDevice(laptop);
      const base = { deviceId: dev, purposeId: 1, avgW: 65, measured: false, note: null, scheduleId: null, scheduleDate: null };
      const a = await r.createSession({ ...base, startedAt: 1000, endedAt: 5000, energyWh: 1, source: "manual" });
      const b = await r.createSession({ ...base, startedAt: 10_000, endedAt: null, energyWh: null, source: "timer" });

      expect((await r.listSessions()).map((s) => s.id)).toEqual([b, a]); // newest first
      expect((await r.listSessions({ from: 6000 })).map((s) => s.id)).toEqual([b]); // running overlaps
      expect((await r.listSessions({ to: 2000 })).map((s) => s.id)).toEqual([a]);

      await r.updateSession(b, { endedAt: 20_000, energyWh: 2 });
      expect((await r.listSessions({ from: 30_000 }))).toHaveLength(0);

      await r.retagSessions([a, b], 2);
      expect((await r.listSessions()).every((s) => s.purposeId === 2)).toBe(true);

      await r.deleteSessions([a]);
      expect((await r.listSessions()).map((s) => s.id)).toEqual([b]);
    });

    it("schedules: generated sessions are unique per day; deleting one records a skip", async () => {
      const r = make();
      const dev = await r.createDevice(laptop);
      const sid = await r.createSchedule({
        deviceId: dev, purposeId: 7, rrule: "FREQ=DAILY", startTime: "22:00", durationMin: 60, dutyCycle: null,
        active: true, startsOn: "2026-11-10",
      });
      const now = Date.parse("2026-11-11T23:00:00+05:30");
      const run = async () => {
        const plan = planScheduleSessions(await r.listSchedules(), await r.listDevices(), await r.scheduleKeys(), now);
        for (const s of plan) await r.createSession(s);
        return plan.length;
      };
      expect(await run()).toBe(2);
      expect(await run()).toBe(0); // idempotent

      const first = (await r.listSessions()).find((s) => s.scheduleDate === "2026-11-10")!;
      expect(first.scheduleId).toBe(sid);
      await r.deleteSessions([first.id]);
      expect(await run()).toBe(0); // skipped day is not regenerated
      expect((await r.scheduleKeys()).has(`${sid}|2026-11-10`)).toBe(true);

      await r.updateSchedule(sid, { active: false });
      expect((await r.listSchedules())[0].active).toBe(false);

      await r.deleteSchedule(sid);
      expect(await r.listSchedules()).toHaveLength(0);
      const left = await r.listSessions();
      expect(left).toHaveLength(1); // the session it created is kept, unlinked
      expect(left[0].scheduleId).toBeNull();
    });

    it("app rules: seeded, upsert, delete", async () => {
      const r = make();
      const rules = await r.listAppRules();
      expect(rules.find((x) => x.processName === "code.exe")?.purposeId).toBe(1);
      expect(rules.find((x) => x.processName === "steam.exe")?.purposeId).toBe(4);
      await r.upsertAppRule("Code.exe", 2);
      await r.upsertAppRule("blender.exe", 1);
      const after = await r.listAppRules();
      expect(after.find((x) => x.processName === "code.exe")?.purposeId).toBe(2);
      await r.deleteAppRule(after.find((x) => x.processName === "blender.exe")!.id);
      expect((await r.listAppRules()).some((x) => x.processName === "blender.exe")).toBe(false);
    });

    it("meter readings", async () => {
      const r = make();
      const id = await r.addMeterReading({ readAt: 2000, readingKwh: 1234.5, note: "bill" });
      await r.addMeterReading({ readAt: 1000, readingKwh: 1200, note: null });
      expect((await r.listMeterReadings()).map((x) => x.readingKwh)).toEqual([1200, 1234.5]);
      await r.deleteMeterReading(id);
      expect(await r.listMeterReadings()).toHaveLength(1);
    });

    it("PC minutes fold into contiguous sessions, preserving energy", async () => {
      const r = make();
      const dev = await r.createDevice({ ...laptop, source: "this_pc" });
      const m = (i: number, wh: number, source: "battery" | "estimated" = "estimated") => ({
        minuteTs: 600_000 + i * 60_000, energyWh: wh, avgW: wh * 60, source, onBattery: source === "battery", processName: null, idle: false,
      });
      await r.recordPcMinute(m(0, 0.5), dev, 1);
      await r.recordPcMinute(m(1, 0.7), dev, 1);
      await r.recordPcMinute(m(1, 0.7), dev, 1); // the same minute twice counts once
      await r.recordPcMinute(m(2, 0.6), dev, 3); // purpose changes: new session
      await r.recordPcMinute(m(3, 0.4, "battery"), dev, 3); // measured changes: new session
      await r.recordPcMinute(m(5, 0.4, "battery"), dev, 3); // gap: new session
      const s = (await r.listSessions()).sort((a, b) => a.startedAt - b.startedAt);
      expect(s).toHaveLength(4);
      expect(s[0]).toMatchObject({ startedAt: 600_000, endedAt: 720_000, source: "pc_monitor", measured: false });
      expect(s[0].energyWh).toBeCloseTo(1.2, 12);
      expect(s[0].avgW).toBeCloseTo(36, 9); // 1.2 Wh over 2 min
      expect(s[2].measured).toBe(true);
    });

    it("backup: export then import into a fresh repo reproduces everything", async () => {
      const r = make();
      const dev = await r.createDevice(laptop);
      const sid = await r.createSchedule({ deviceId: dev, purposeId: 7, rrule: "FREQ=DAILY", startTime: "22:00", durationMin: 60, dutyCycle: null, active: true, startsOn: "2026-11-10" });
      const now = Date.parse("2026-11-11T23:00:00+05:30");
      for (const s of planScheduleSessions(await r.listSchedules(), await r.listDevices(), await r.scheduleKeys(), now)) await r.createSession(s);
      const first = (await r.listSessions()).find((s) => s.scheduleDate === "2026-11-10")!;
      await r.deleteSessions([first.id]); // creates a skip
      await r.addMeterReading({ readAt: 5, readingKwh: 100, note: null });
      const exported = await r.exportAll();

      const fresh = make();
      await fresh.createDevice({ ...laptop, name: "Will be replaced" });
      await fresh.importAll(exported);
      const again = await fresh.exportAll();
      const norm = (d: typeof exported) => ({ ...d, appRules: [...d.appRules].sort((a, b) => a.id - b.id), scheduleSkips: [...d.scheduleSkips].sort() });
      expect(norm(again)).toEqual(norm(exported));
      expect(again.scheduleSkips).toContain(`${sid}|2026-11-10`);
      // The restored skip still prevents regeneration, and new rows get fresh ids.
      const plan = planScheduleSessions(await fresh.listSchedules(), await fresh.listDevices(), await fresh.scheduleKeys(), now);
      expect(plan).toHaveLength(0);
      const newId = await fresh.createDevice({ ...laptop, name: "New" });
      expect(exported.devices.some((d) => d.id === newId)).toBe(false);
    });

    it("purposes: add, rename, archive", async () => {
      const r = make();
      const id = await r.createPurpose({ name: "Shop", color: "#fff", icon: "circle-dot", isDefault: false, sortOrder: 99, archived: false });
      await r.updatePurpose(id, { name: "Tailoring", archived: true });
      expect((await r.listPurposes()).at(-1)).toMatchObject({ name: "Tailoring", archived: true, isDefault: false });
    });
  });
}

scenario("SqliteRepo (real migrations)", () => new SqliteRepo(sqliteDb()));
scenario("MemoryRepo", () => new MemoryRepo());
