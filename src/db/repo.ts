/**
 * Repository: the only place the UI reads and writes domain data.
 *
 * Two implementations share one interface:
 *  - SqliteRepo: the desktop app (tauri-plugin-sql, migrations in src-tauri/migrations).
 *  - MemoryRepo: plain-browser preview and unit tests; optionally persisted to localStorage.
 */
import type { AppRule, Device, MeterReading, NewDevice, NewSchedule, NewSession, PcMinute, Purpose, Schedule, Session } from "@/core/model";
import { DEFAULT_APP_RULES, DEFAULT_PURPOSES } from "@/core/presets";
import type { BackupData } from "@/core/backup";

/** Everything in a backup except settings (stored separately). */
export type RepoData = Omit<BackupData, "settings">;

export interface SessionQuery {
  /** Sessions overlapping [from, to). A running session overlaps everything after its start. */
  from?: number;
  to?: number;
  deviceId?: number;
  purposeId?: number;
}

export interface Repo {
  listPurposes(): Promise<Purpose[]>;
  createPurpose(p: Omit<Purpose, "id">): Promise<number>;
  updatePurpose(id: number, patch: Partial<Omit<Purpose, "id">>): Promise<void>;

  listDevices(): Promise<Device[]>;
  createDevice(d: NewDevice): Promise<number>;
  updateDevice(id: number, patch: Partial<Omit<Device, "id">>): Promise<void>;

  listSessions(q?: SessionQuery): Promise<Session[]>;
  createSession(s: NewSession): Promise<number>;
  updateSession(id: number, patch: Partial<Omit<Session, "id">>): Promise<void>;
  /** Deleting a schedule-generated session records a skip, so it is not regenerated. */
  deleteSessions(ids: number[]): Promise<void>;
  retagSessions(ids: number[], purposeId: number): Promise<void>;

  listSchedules(): Promise<Schedule[]>;
  createSchedule(s: NewSchedule): Promise<number>;
  updateSchedule(id: number, patch: Partial<Omit<Schedule, "id">>): Promise<void>;
  deleteSchedule(id: number): Promise<void>;
  /** Keys "scheduleId|YYYY-MM-DD" that already have a session or a skip. */
  scheduleKeys(): Promise<Set<string>>;

  listAppRules(): Promise<AppRule[]>;
  upsertAppRule(processName: string, purposeId: number): Promise<void>;
  deleteAppRule(id: number): Promise<void>;

  listMeterReadings(): Promise<MeterReading[]>;
  addMeterReading(r: Omit<MeterReading, "id">): Promise<number>;
  deleteMeterReading(id: number): Promise<void>;

  /**
   * Store one This-PC minute in pc_minutes and fold it into a pc_monitor session: extend the
   * device's session that ends exactly at this minute with the same purpose and Measured
   * flag, or start a new one. Energy is preserved exactly; avg_w = energy / duration.
   */
  recordPcMinute(m: PcMinute, deviceId: number, purposeId: number): Promise<void>;

  /** Everything, for a backup file. */
  exportAll(): Promise<RepoData>;
  /** Replace everything with a (validated) backup. IDs are kept so references stay intact. */
  importAll(data: RepoData): Promise<void>;
}

const MINUTE = 60_000;
/** Average watts that preserves energy over [start, end). */
const avgOver = (wh: number, start: number, end: number) => (wh * 3_600_000) / Math.max(1, end - start);

export const scheduleKey = (scheduleId: number, date: string) => `${scheduleId}|${date}`;

const overlaps = (s: Session, q: SessionQuery) =>
  (q.to === undefined || s.startedAt < q.to) &&
  (q.from === undefined || s.endedAt === null || s.endedAt > q.from) &&
  (q.deviceId === undefined || s.deviceId === q.deviceId) &&
  (q.purposeId === undefined || s.purposeId === q.purposeId);

/* ------------------------------------------------------------------ */
/* In-memory (browser preview, tests)                                  */
/* ------------------------------------------------------------------ */

interface MemoryData {
  purposes: Purpose[];
  devices: Device[];
  sessions: Session[];
  schedules: Schedule[];
  skips: string[];
  nextId: number;
  appRules?: AppRule[];
  readings?: MeterReading[];
  pcMinutes?: PcMinute[];
}

export class MemoryRepo implements Repo {
  private d: MemoryData;

  constructor(private storageKey?: string) {
    const saved = storageKey && typeof localStorage !== "undefined" ? localStorage.getItem(storageKey) : null;
    this.d = saved
      ? (JSON.parse(saved) as MemoryData)
      : {
          purposes: DEFAULT_PURPOSES.map((p, i) => ({ id: i + 1, ...p, isDefault: true, sortOrder: i + 1, archived: false })),
          devices: [], sessions: [], schedules: [], skips: [], nextId: 100,
        };
    if (!this.d.appRules) {
      this.d.appRules = DEFAULT_APP_RULES.flatMap(([processName, purpose], i) => {
        const p = this.d.purposes.find((x) => x.name === purpose && x.isDefault);
        return p ? [{ id: 1000 + i, processName, purposeId: p.id }] : [];
      });
    }
    this.d.readings ??= [];
    this.d.pcMinutes ??= [];
  }

  private save() {
    if (this.storageKey && typeof localStorage !== "undefined") localStorage.setItem(this.storageKey, JSON.stringify(this.d));
  }
  private id() {
    return this.d.nextId++;
  }

  async listPurposes() { return [...this.d.purposes].sort((a, b) => a.sortOrder - b.sortOrder); }
  async createPurpose(p: Omit<Purpose, "id">) { const id = this.id(); this.d.purposes.push({ ...p, id }); this.save(); return id; }
  async updatePurpose(id: number, patch: Partial<Purpose>) { Object.assign(this.d.purposes.find((x) => x.id === id)!, patch); this.save(); }

  async listDevices() { return [...this.d.devices]; }
  async createDevice(dv: NewDevice) { const id = this.id(); this.d.devices.push({ ...dv, id, archived: false, createdAt: Date.now() }); this.save(); return id; }
  async updateDevice(id: number, patch: Partial<Device>) { Object.assign(this.d.devices.find((x) => x.id === id)!, patch); this.save(); }

  async listSessions(q: SessionQuery = {}) {
    return this.d.sessions.filter((s) => overlaps(s, q)).sort((a, b) => b.startedAt - a.startedAt);
  }
  async createSession(s: NewSession) {
    if (s.scheduleId !== null && this.d.sessions.some((x) => x.scheduleId === s.scheduleId && x.scheduleDate === s.scheduleDate)) {
      throw new Error("Schedule session already exists");
    }
    const id = this.id();
    const now = Date.now();
    this.d.sessions.push({ ...s, id, createdAt: now, updatedAt: now });
    this.save();
    return id;
  }
  async updateSession(id: number, patch: Partial<Session>) {
    Object.assign(this.d.sessions.find((x) => x.id === id)!, patch, { updatedAt: Date.now() });
    this.save();
  }
  async deleteSessions(ids: number[]) {
    const set = new Set(ids);
    for (const s of this.d.sessions) if (set.has(s.id) && s.scheduleId !== null) this.d.skips.push(scheduleKey(s.scheduleId, s.scheduleDate!));
    this.d.sessions = this.d.sessions.filter((s) => !set.has(s.id));
    this.save();
  }
  async retagSessions(ids: number[], purposeId: number) {
    const set = new Set(ids);
    const now = Date.now();
    for (const s of this.d.sessions) if (set.has(s.id)) { s.purposeId = purposeId; s.updatedAt = now; }
    this.save();
  }

  async listSchedules() { return [...this.d.schedules]; }
  async createSchedule(s: NewSchedule) { const id = this.id(); this.d.schedules.push({ ...s, id }); this.save(); return id; }
  async updateSchedule(id: number, patch: Partial<Schedule>) { Object.assign(this.d.schedules.find((x) => x.id === id)!, patch); this.save(); }
  async deleteSchedule(id: number) {
    this.d.schedules = this.d.schedules.filter((s) => s.id !== id);
    for (const s of this.d.sessions) if (s.scheduleId === id) { s.scheduleId = null; s.scheduleDate = null; }
    this.d.skips = this.d.skips.filter((k) => !k.startsWith(`${id}|`));
    this.save();
  }
  async exportAll(): Promise<RepoData> {
    const skips = [...this.d.skips];
    return structuredClone({
      purposes: this.d.purposes, devices: this.d.devices, sessions: this.d.sessions, schedules: this.d.schedules,
      scheduleSkips: skips, appRules: this.d.appRules!, meterReadings: this.d.readings!,
    });
  }
  async importAll(x: RepoData) {
    const c = structuredClone(x);
    const maxId = Math.max(99, ...[...c.purposes, ...c.devices, ...c.sessions, ...c.schedules, ...c.appRules, ...c.meterReadings].map((r) => r.id));
    this.d = {
      purposes: c.purposes, devices: c.devices, sessions: c.sessions, schedules: c.schedules, skips: c.scheduleSkips,
      appRules: c.appRules, readings: c.meterReadings, pcMinutes: [], nextId: maxId + 1,
    };
    this.save();
  }
  async scheduleKeys() {
    const keys = new Set(this.d.skips);
    for (const s of this.d.sessions) if (s.scheduleId !== null) keys.add(scheduleKey(s.scheduleId, s.scheduleDate!));
    return keys;
  }

  async listAppRules() { return [...this.d.appRules!].sort((a, b) => a.processName.localeCompare(b.processName)); }
  async upsertAppRule(processName: string, purposeId: number) {
    const name = processName.trim().toLowerCase();
    const r = this.d.appRules!.find((x) => x.processName === name);
    if (r) r.purposeId = purposeId; else this.d.appRules!.push({ id: this.id(), processName: name, purposeId });
    this.save();
  }
  async deleteAppRule(id: number) { this.d.appRules = this.d.appRules!.filter((r) => r.id !== id); this.save(); }

  async listMeterReadings() { return [...this.d.readings!].sort((a, b) => a.readAt - b.readAt); }
  async addMeterReading(r: Omit<MeterReading, "id">) { const id = this.id(); this.d.readings!.push({ ...r, id }); this.save(); return id; }
  async deleteMeterReading(id: number) { this.d.readings = this.d.readings!.filter((r) => r.id !== id); this.save(); }

  async recordPcMinute(m: PcMinute, deviceId: number, purposeId: number) {
    if (this.d.pcMinutes!.some((x) => x.minuteTs === m.minuteTs)) return; // already counted
    this.d.pcMinutes = [...this.d.pcMinutes!, m].slice(-2000);
    const measured = m.source === "battery";
    const cur = this.d.sessions.find((x) => x.deviceId === deviceId && x.source === "pc_monitor" && x.endedAt === m.minuteTs && x.purposeId === purposeId && x.measured === measured);
    if (cur) {
      const end = m.minuteTs + MINUTE;
      const wh = (cur.energyWh ?? 0) + m.energyWh;
      Object.assign(cur, { endedAt: end, energyWh: wh, avgW: avgOver(wh, cur.startedAt, end), updatedAt: Date.now() });
      this.save();
    } else {
      await this.createSession({
        deviceId, purposeId, startedAt: m.minuteTs, endedAt: m.minuteTs + MINUTE, avgW: avgOver(m.energyWh, m.minuteTs, m.minuteTs + MINUTE),
        energyWh: m.energyWh, source: "pc_monitor", measured, note: null, scheduleId: null, scheduleDate: null,
      });
    }
  }
}

/* ------------------------------------------------------------------ */
/* SQLite (desktop app)                                                */
/* ------------------------------------------------------------------ */

export type SqlDb = {
  execute(query: string, bindValues?: unknown[]): Promise<{ rowsAffected: number; lastInsertId?: number }>;
  select<T>(query: string, bindValues?: unknown[]): Promise<T>;
};

type Row = Record<string, unknown>;
const b = (v: unknown) => v === 1 || v === true;
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

const toPurpose = (r: Row): Purpose => ({
  id: Number(r.id), name: String(r.name), color: String(r.color), icon: String(r.icon),
  isDefault: b(r.is_default), sortOrder: Number(r.sort_order), archived: b(r.archived),
});
const toDevice = (r: Row): Device => ({
  id: Number(r.id), name: String(r.name), icon: String(r.icon), category: String(r.category),
  defaultPurposeId: n(r.default_purpose_id), room: (r.room as string) ?? null, ratedW: Number(r.rated_w),
  standbyW: Number(r.standby_w), dutyCycle: Number(r.duty_cycle), source: r.source as Device["source"],
  maxSessionHours: Number(r.max_session_hours), archived: b(r.archived), createdAt: Number(r.created_at),
});
const toSession = (r: Row): Session => ({
  id: Number(r.id), deviceId: Number(r.device_id), purposeId: Number(r.purpose_id), startedAt: Number(r.started_at),
  endedAt: n(r.ended_at), avgW: Number(r.avg_w ?? 0), energyWh: n(r.energy_wh), source: r.source as Session["source"],
  measured: b(r.measured), note: (r.note as string) ?? null, scheduleId: n(r.schedule_id),
  scheduleDate: (r.schedule_date as string) ?? null, createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
});
const toSchedule = (r: Row): Schedule => ({
  id: Number(r.id), deviceId: Number(r.device_id), purposeId: Number(r.purpose_id), rrule: String(r.rrule),
  startTime: String(r.start_time), durationMin: Number(r.duration_min), dutyCycle: n(r.duty_cycle),
  active: b(r.active), startsOn: String(r.starts_on),
});

/** camelCase field → snake_case column, for patch updates. */
const COLS: Record<string, string> = {
  name: "name", color: "color", icon: "icon", isDefault: "is_default", sortOrder: "sort_order", archived: "archived",
  category: "category", defaultPurposeId: "default_purpose_id", room: "room", ratedW: "rated_w", standbyW: "standby_w",
  dutyCycle: "duty_cycle", source: "source", maxSessionHours: "max_session_hours",
  deviceId: "device_id", purposeId: "purpose_id", startedAt: "started_at", endedAt: "ended_at", avgW: "avg_w",
  energyWh: "energy_wh", measured: "measured", note: "note", scheduleId: "schedule_id", scheduleDate: "schedule_date",
  updatedAt: "updated_at", rrule: "rrule", startTime: "start_time", durationMin: "duration_min", active: "active",
  startsOn: "starts_on",
};
const val = (v: unknown) => (typeof v === "boolean" ? (v ? 1 : 0) : v);

export class SqliteRepo implements Repo {
  constructor(private db: SqlDb) {}

  private async patch(table: string, id: number, patch: Record<string, unknown>) {
    const keys = Object.keys(patch).filter((k) => COLS[k]);
    if (!keys.length) return;
    const sets = keys.map((k, i) => `${COLS[k]} = $${i + 1}`).join(", ");
    await this.db.execute(`UPDATE ${table} SET ${sets} WHERE id = $${keys.length + 1}`, [...keys.map((k) => val(patch[k])), id]);
  }
  private async insert(table: string, row: Record<string, unknown>): Promise<number> {
    const keys = Object.keys(row);
    const r = await this.db.execute(
      `INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})`,
      keys.map((k) => val(row[k])),
    );
    return Number(r.lastInsertId);
  }

  async listPurposes() { return (await this.db.select<Row[]>("SELECT * FROM purposes ORDER BY sort_order")).map(toPurpose); }
  async createPurpose(p: Omit<Purpose, "id">) {
    return this.insert("purposes", { name: p.name, color: p.color, icon: p.icon, is_default: p.isDefault, sort_order: p.sortOrder, archived: p.archived });
  }
  async updatePurpose(id: number, patch: Partial<Purpose>) { await this.patch("purposes", id, patch); }

  async listDevices() { return (await this.db.select<Row[]>("SELECT * FROM devices ORDER BY id")).map(toDevice); }
  async createDevice(d: NewDevice) {
    return this.insert("devices", {
      name: d.name, icon: d.icon, category: d.category, default_purpose_id: d.defaultPurposeId, room: d.room,
      rated_w: d.ratedW, standby_w: d.standbyW, duty_cycle: d.dutyCycle, source: d.source,
      max_session_hours: d.maxSessionHours, archived: false, created_at: Date.now(),
    });
  }
  async updateDevice(id: number, patch: Partial<Device>) { await this.patch("devices", id, patch); }

  async listSessions(q: SessionQuery = {}) {
    const where: string[] = [];
    const args: unknown[] = [];
    const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace("?", `$${args.length}`)); };
    if (q.to !== undefined) add("started_at < ?", q.to);
    if (q.from !== undefined) add("(ended_at IS NULL OR ended_at > ?)", q.from);
    if (q.deviceId !== undefined) add("device_id = ?", q.deviceId);
    if (q.purposeId !== undefined) add("purpose_id = ?", q.purposeId);
    const sql = `SELECT * FROM sessions ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY started_at DESC`;
    return (await this.db.select<Row[]>(sql, args)).map(toSession);
  }
  async createSession(s: NewSession) {
    const now = Date.now();
    return this.insert("sessions", {
      device_id: s.deviceId, purpose_id: s.purposeId, started_at: s.startedAt, ended_at: s.endedAt, avg_w: s.avgW,
      energy_wh: s.energyWh, source: s.source, measured: s.measured, note: s.note, schedule_id: s.scheduleId,
      schedule_date: s.scheduleDate, created_at: now, updated_at: now,
    });
  }
  async updateSession(id: number, patch: Partial<Session>) { await this.patch("sessions", id, { ...patch, updatedAt: Date.now() }); }
  async deleteSessions(ids: number[]) {
    for (const id of ids) {
      const rows = await this.db.select<Row[]>("SELECT schedule_id, schedule_date FROM sessions WHERE id = $1", [id]);
      if (rows[0]?.schedule_id != null) {
        await this.db.execute(
          "INSERT OR IGNORE INTO schedule_exceptions (schedule_id, local_date) VALUES ($1, $2)",
          [rows[0].schedule_id, rows[0].schedule_date],
        );
      }
      await this.db.execute("DELETE FROM sessions WHERE id = $1", [id]);
    }
  }
  async retagSessions(ids: number[], purposeId: number) {
    const now = Date.now();
    for (const id of ids) await this.db.execute("UPDATE sessions SET purpose_id = $1, updated_at = $2 WHERE id = $3", [purposeId, now, id]);
  }

  async listSchedules() { return (await this.db.select<Row[]>("SELECT * FROM schedules ORDER BY id")).map(toSchedule); }
  async createSchedule(s: NewSchedule) {
    return this.insert("schedules", {
      device_id: s.deviceId, purpose_id: s.purposeId, rrule: s.rrule, start_time: s.startTime,
      duration_min: s.durationMin, duty_cycle: s.dutyCycle, active: s.active, starts_on: s.startsOn,
    });
  }
  async updateSchedule(id: number, patch: Partial<Schedule>) { await this.patch("schedules", id, patch); }
  async deleteSchedule(id: number) {
    await this.db.execute("UPDATE sessions SET schedule_id = NULL, schedule_date = NULL WHERE schedule_id = $1", [id]);
    await this.db.execute("DELETE FROM schedule_exceptions WHERE schedule_id = $1", [id]);
    await this.db.execute("DELETE FROM schedules WHERE id = $1", [id]);
  }
  async exportAll(): Promise<RepoData> {
    const skips = await this.db.select<Row[]>("SELECT schedule_id, local_date FROM schedule_exceptions");
    return {
      purposes: await this.listPurposes(),
      devices: await this.listDevices(),
      sessions: (await this.db.select<Row[]>("SELECT * FROM sessions ORDER BY id")).map(toSession),
      schedules: await this.listSchedules(),
      scheduleSkips: skips.map((r) => scheduleKey(Number(r.schedule_id), String(r.local_date))),
      appRules: await this.listAppRules(),
      meterReadings: await this.listMeterReadings(),
    };
  }
  async importAll(x: RepoData) {
    // Children first, so foreign keys never point at a missing row.
    for (const t of ["schedule_exceptions", "pc_minutes", "sessions", "schedules", "app_rules", "meter_readings", "devices", "purposes"]) {
      await this.db.execute(`DELETE FROM ${t}`);
    }
    for (const p of x.purposes) {
      await this.insert("purposes", { id: p.id, name: p.name, color: p.color, icon: p.icon, is_default: p.isDefault, sort_order: p.sortOrder, archived: p.archived });
    }
    for (const d of x.devices) {
      await this.insert("devices", {
        id: d.id, name: d.name, icon: d.icon, category: d.category, default_purpose_id: d.defaultPurposeId, room: d.room,
        rated_w: d.ratedW, standby_w: d.standbyW, duty_cycle: d.dutyCycle, source: d.source, plug_config_json: null,
        max_session_hours: d.maxSessionHours, archived: d.archived, created_at: d.createdAt,
      });
    }
    for (const sc of x.schedules) {
      await this.insert("schedules", {
        id: sc.id, device_id: sc.deviceId, purpose_id: sc.purposeId, rrule: sc.rrule, start_time: sc.startTime,
        duration_min: sc.durationMin, duty_cycle: sc.dutyCycle, active: sc.active, starts_on: sc.startsOn,
      });
    }
    for (const se of x.sessions) {
      await this.insert("sessions", {
        id: se.id, device_id: se.deviceId, purpose_id: se.purposeId, started_at: se.startedAt, ended_at: se.endedAt,
        avg_w: se.avgW, energy_wh: se.energyWh, source: se.source, measured: se.measured, note: se.note,
        schedule_id: se.scheduleId, schedule_date: se.scheduleDate, created_at: se.createdAt, updated_at: se.updatedAt,
      });
    }
    for (const k of x.scheduleSkips) {
      const [sid, date] = k.split("|");
      await this.db.execute("INSERT OR IGNORE INTO schedule_exceptions (schedule_id, local_date) VALUES ($1, $2)", [Number(sid), date]);
    }
    for (const r of x.appRules) await this.insert("app_rules", { id: r.id, process_name: r.processName, purpose_id: r.purposeId });
    for (const m of x.meterReadings) await this.insert("meter_readings", { id: m.id, read_at: m.readAt, reading_kwh: m.readingKwh, note: m.note });
  }
  async scheduleKeys() {
    const a = await this.db.select<Row[]>("SELECT schedule_id, schedule_date FROM sessions WHERE schedule_id IS NOT NULL");
    const b2 = await this.db.select<Row[]>("SELECT schedule_id, local_date AS schedule_date FROM schedule_exceptions");
    return new Set([...a, ...b2].map((r) => scheduleKey(Number(r.schedule_id), String(r.schedule_date))));
  }

  async listAppRules() {
    const rows = await this.db.select<Row[]>("SELECT * FROM app_rules ORDER BY process_name");
    return rows.map((r) => ({ id: Number(r.id), processName: String(r.process_name), purposeId: Number(r.purpose_id) }));
  }
  async upsertAppRule(processName: string, purposeId: number) {
    await this.db.execute(
      "INSERT INTO app_rules (process_name, purpose_id) VALUES ($1, $2) ON CONFLICT(process_name) DO UPDATE SET purpose_id = excluded.purpose_id",
      [processName.trim().toLowerCase(), purposeId],
    );
  }
  async deleteAppRule(id: number) { await this.db.execute("DELETE FROM app_rules WHERE id = $1", [id]); }

  async listMeterReadings() {
    const rows = await this.db.select<Row[]>("SELECT * FROM meter_readings ORDER BY read_at");
    return rows.map((r) => ({ id: Number(r.id), readAt: Number(r.read_at), readingKwh: Number(r.reading_kwh), note: (r.note as string) ?? null }));
  }
  async addMeterReading(r: Omit<MeterReading, "id">) {
    return this.insert("meter_readings", { read_at: r.readAt, reading_kwh: r.readingKwh, note: r.note });
  }
  async deleteMeterReading(id: number) { await this.db.execute("DELETE FROM meter_readings WHERE id = $1", [id]); }

  async recordPcMinute(m: PcMinute, deviceId: number, purposeId: number) {
    // A minute is counted once: if it is already stored, do nothing.
    const ins = await this.db.execute(
      `INSERT OR IGNORE INTO pc_minutes (minute_ts, energy_wh, avg_w, source, on_battery, process_name, purpose_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [m.minuteTs, m.energyWh, m.avgW, m.source, m.onBattery ? 1 : 0, m.processName, purposeId],
    );
    if (ins.rowsAffected === 0) return;
    const measured = m.source === "battery";
    const rows = await this.db.select<Row[]>(
      `SELECT id, started_at, energy_wh FROM sessions
       WHERE device_id = $1 AND source = 'pc_monitor' AND ended_at = $2 AND purpose_id = $3 AND measured = $4
       ORDER BY id DESC LIMIT 1`,
      [deviceId, m.minuteTs, purposeId, measured ? 1 : 0],
    );
    const end = m.minuteTs + MINUTE;
    if (rows[0]) {
      const wh = Number(rows[0].energy_wh ?? 0) + m.energyWh;
      await this.db.execute(
        "UPDATE sessions SET ended_at = $1, energy_wh = $2, avg_w = $3, updated_at = $4 WHERE id = $5",
        [end, wh, avgOver(wh, Number(rows[0].started_at), end), Date.now(), rows[0].id],
      );
    } else {
      await this.createSession({
        deviceId, purposeId, startedAt: m.minuteTs, endedAt: end, avgW: avgOver(m.energyWh, m.minuteTs, end),
        energyWh: m.energyWh, source: "pc_monitor", measured, note: null, scheduleId: null, scheduleDate: null,
      });
    }
    // Raw minutes are detail only; sessions carry the history. Keep 90 days.
    await this.db.execute("DELETE FROM pc_minutes WHERE minute_ts < $1", [m.minuteTs - 90 * 86_400_000]);
  }
}
