/**
 * The tariff file in force: a manual edit (if any) > the last good remote copy (if newer) >
 * the bundled file. Remote copies are fetched at launch and every 24 hours from the project's
 * GitHub repo, vetted, and cached in the settings table beside the database.
 */
import { create } from "zustand";
import { REMOTE_TARIFF_URL } from "@/app/constants";
import { bundledTariffFile } from "@/core/tariff/data";
import { changedVersions, vetTariffFile } from "@/core/tariff/remote";
import { tariffFileSchema, type TariffFile } from "@/core/tariff/schema";
import { loadSettings, recordTariffVersions, saveSetting } from "@/db";

export type TariffOrigin = "bundled" | "remote" | "custom";

interface Cached { json: unknown; fetchedAt: number }

interface TariffState {
  file: TariffFile;
  origin: TariffOrigin;
  remoteFetchedAt: number | null;
  lastCheck: { at: number; result: string } | null;
  init(): Promise<void>;
  /** Returns a message describing the outcome; notifies via `onUpdated` when rates changed. */
  checkForUpdates(onUpdated?: (msg: string) => void): Promise<string>;
  setCustom(json: string): Promise<string | null>;
  resetToOfficial(): Promise<void>;
}

const pick = (remote: TariffFile | null, custom: TariffFile | null): { file: TariffFile; origin: TariffOrigin } =>
  custom ? { file: custom, origin: "custom" }
    : remote && remote.updatedAt >= bundledTariffFile.updatedAt ? { file: remote, origin: "remote" }
    : { file: bundledTariffFile, origin: "bundled" };

let remoteFile: TariffFile | null = null;
let customFile: TariffFile | null = null;

export const useTariffs = create<TariffState>((set, get) => ({
  file: bundledTariffFile,
  origin: "bundled",
  remoteFetchedAt: null,
  lastCheck: null,

  async init() {
    const s = await loadSettings().catch(() => ({} as Record<string, unknown>));
    const cached = s.remoteTariff as Cached | undefined;
    if (cached) {
      const v = vetTariffFile(cached.json, bundledTariffFile);
      if (v.ok) { remoteFile = v.file; set({ remoteFetchedAt: cached.fetchedAt }); }
    }
    if (s.customTariff) {
      const c = tariffFileSchema.safeParse(s.customTariff);
      if (c.success) customFile = c.data;
    }
    set(pick(remoteFile, customFile));
  },

  async checkForUpdates(onUpdated) {
    const finish = (result: string) => { set({ lastCheck: { at: Date.now(), result } }); return result; };
    if (!REMOTE_TARIFF_URL) return finish("Online rate updates aren't set up in this build.");
    let json: unknown;
    try {
      const res = await fetch(REMOTE_TARIFF_URL, { cache: "no-store" });
      if (!res.ok) return finish(`Couldn't check for new rates (HTTP ${res.status}).`);
      json = await res.json();
    } catch {
      return finish("Couldn't check for new rates. Are you online?");
    }
    const v = vetTariffFile(json, bundledTariffFile);
    if (!v.ok) {
      console.warn("Rejected remote tariff file", v.errors);
      return finish("A new rates file was found but failed its checks, so the current rates are kept.");
    }
    const prev = remoteFile ?? bundledTariffFile;
    const changed = changedVersions(prev, v.file);
    remoteFile = v.file;
    const fetchedAt = Date.now();
    await saveSetting("remoteTariff", { json, fetchedAt });
    await recordTariffVersions(v.file.tariffs, fetchedAt);
    set({ remoteFetchedAt: fetchedAt, ...pick(remoteFile, customFile) });
    if (!changed.length) return finish("Rates are up to date.");
    const latest = changed.map((t) => t.effectiveFrom).sort().at(-1)!;
    const msg = `Rates updated, effective ${new Date(`${latest}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.`;
    if (get().origin !== "custom") onUpdated?.(msg);
    return finish(msg);
  },

  async setCustom(text) {
    let json: unknown;
    try { json = JSON.parse(text); } catch (e) { return `Not valid JSON: ${(e as Error).message}`; }
    const c = tariffFileSchema.safeParse(json);
    if (!c.success) return c.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    customFile = c.data;
    await saveSetting("customTariff", json);
    await recordTariffVersions(c.data.tariffs);
    set(pick(remoteFile, customFile));
    return null;
  },

  async resetToOfficial() {
    customFile = null;
    await saveSetting("customTariff", null);
    set(pick(remoteFile, customFile));
  },
}));

/** The tariff file in force (re-renders when it changes). */
export const useTariffFile = () => useTariffs((s) => s.file);
