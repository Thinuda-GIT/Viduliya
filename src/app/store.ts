/**
 * UI state (Zustand). Settings are mirrored to the `settings` table and loaded at startup.
 */
import { create } from "zustand";
import { loadSettings, recordTariffVersions, saveSetting } from "@/db";
import { bundledTariffFile } from "@/core/tariff/data";
import i18n from "@/i18n";

export type Theme = "dark" | "light";
export type Route = "dashboard" | "devices" | "history" | "insights" | "bill" | "settings";

export interface Settings {
  theme: Theme;
  language: "en" | "si" | "ta";
  /** Include the SSCL levy in bills. On by default (the tariff file's defaultOn). */
  ssclOn: boolean;
  /** Day of month the billing cycle starts (1–28). */
  cycleDay: number;
  /** Scale block limits by cycle days ÷ 30. Off by default. */
  prorateBy30: boolean;
  /** "domestic" or "domestic_tou". */
  tariffCategory: "domestic" | "domestic_tou";

  /** This-PC monitor on/off. */
  pcMonitor: boolean;
  /** Power profile for the AC estimate. null until detected (laptop if a battery exists). */
  pcProfile: PcProfile | null;
  /** Opt-in: tag PC minutes by foreground executable. Off by default. */
  foregroundTracking: boolean;
  /** Closing the window hides Viduli to the tray. */
  closeToTray: boolean;
  /** OS notifications (cliffs, forgotten timers, daily summary). */
  notifications: boolean;
  /** "HH:MM" for the optional daily summary, or null for none. */
  dailySummaryAt: string | null;
  /** Keys of notifications already sent (so each is sent once). */
  notified: string[];
  /** First-run onboarding finished. */
  onboarded: boolean;
  /** The "still running in the tray" note has been shown. */
  trayNoteShown: boolean;
}

export interface PcProfile {
  kind: "laptop" | "desktop";
  idleW: number;
  loadW: number;
  monitorW: number;
  chargerEfficiency: number;
  /** When the calibration wizard last measured idleW/loadW, else null (defaults). */
  calibratedAt: number | null;
}

/** Spec defaults: laptop idle 8 W / load 45 W; desktop idle 60 W / load 250 W (+ monitor). */
export const defaultProfile = (kind: PcProfile["kind"]): PcProfile =>
  kind === "laptop"
    ? { kind, idleW: 8, loadW: 45, monitorW: 0, chargerEfficiency: 0.9, calibratedAt: null }
    : { kind, idleW: 60, loadW: 250, monitorW: 25, chargerEfficiency: 0.9, calibratedAt: null };

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  language: "en",
  ssclOn: true,
  cycleDay: 1,
  prorateBy30: false,
  tariffCategory: "domestic",
  pcMonitor: true,
  pcProfile: null,
  foregroundTracking: false,
  closeToTray: true,
  notifications: true,
  dailySummaryAt: null,
  notified: [],
  onboarded: false,
  trayNoteShown: false,
};

interface AppState {
  route: Route;
  settings: Settings;
  ready: boolean;
  navigate(route: Route): void;
  init(): Promise<void>;
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void;
}

function applySideEffects(s: Settings) {
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.lang = s.language;
  if (i18n.language !== s.language) void i18n.changeLanguage(s.language);
}

export const useApp = create<AppState>((set, get) => ({
  route: "dashboard",
  settings: DEFAULT_SETTINGS,
  ready: false,
  navigate: (route) => set({ route }),
  async init() {
    const stored = await loadSettings().catch(() => ({}));
    // Keep every tariff version ever loaded, for historical pricing.
    void recordTariffVersions(bundledTariffFile.tariffs).catch(console.warn);
    const settings = { ...DEFAULT_SETTINGS, ...(stored as Partial<Settings>) };
    applySideEffects(settings);
    set({ settings, ready: true });
  },
  setSetting(key, value) {
    const settings = { ...get().settings, [key]: value };
    applySideEffects(settings);
    set({ settings });
    void saveSetting(key, value);
  },
}));
