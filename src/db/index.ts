/**
 * Database access. In the desktop app this is SQLite via tauri-plugin-sql; migrations are
 * applied by the Rust side on load (src-tauri/migrations). When the UI runs in a plain
 * browser (`npm run dev` without Tauri), a localStorage-backed fallback keeps settings
 * working so the UI can still be developed and previewed.
 */
import { isTauri } from "@tauri-apps/api/core";
import { DB_URL } from "@/app/constants";
import type { Tariff } from "@/core/tariff/schema";

import { MemoryRepo, SqliteRepo, type Repo, type SqlDb } from "./repo";

let dbPromise: Promise<SqlDb | null> | null = null;

/** The SQLite handle, or null when running outside Tauri. */
export function getDb(): Promise<SqlDb | null> {
  if (!dbPromise) {
    dbPromise = (async () => {
      if (!isTauri()) return null;
      const { default: Database } = await import("@tauri-apps/plugin-sql");
      return (await Database.load(DB_URL)) as unknown as SqlDb;
    })();
  }
  return dbPromise;
}

const LS_PREFIX = "viduli.settings.";

/** Read all settings as a key → value map. */
export async function loadSettings(): Promise<Record<string, unknown>> {
  const db = await getDb();
  if (!db) {
    const out: Record<string, unknown> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith(LS_PREFIX)) out[k.slice(LS_PREFIX.length)] = JSON.parse(localStorage.getItem(k)!);
    }
    return out;
  }
  const rows = await db.select<{ key: string; value_json: string }[]>("SELECT key, value_json FROM settings");
  return Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value_json)]));
}

/** Upsert one setting. */
export async function saveSetting(key: string, value: unknown): Promise<void> {
  const db = await getDb();
  if (!db) {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
    return;
  }
  await db.execute(
    "INSERT INTO settings (key, value_json) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
    [key, JSON.stringify(value)],
  );
}

/**
 * Record every tariff version ever loaded (for historical pricing). Existing rows are kept:
 * a version id is immutable once published.
 */
export async function recordTariffVersions(tariffs: Tariff[], fetchedAt = Date.now()): Promise<void> {
  const db = await getDb();
  if (!db) return;
  for (const t of tariffs) {
    await db.execute(
      `INSERT OR IGNORE INTO tariff_versions (id, category, effective_from, effective_to, json, source_url, fetched_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [t.id, t.category, t.effectiveFrom, t.effectiveTo, JSON.stringify(t), t.sourceUrl ?? null, fetchedAt],
    );
  }
}

let repoPromise: Promise<Repo> | null = null;

/** The app's repository: SQLite in the desktop app, localStorage-backed memory in a browser. */
export function getRepo(): Promise<Repo> {
  if (!repoPromise) {
    repoPromise = getDb().then((db) => (db ? new SqliteRepo(db) : new MemoryRepo("viduli.data")));
  }
  return repoPromise;
}
