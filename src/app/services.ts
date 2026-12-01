/**
 * App services: saving/opening files, app updates (never silent), background checks for new
 * rates and app versions, and start-with-Windows.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { REPO } from "./constants";
import { native, notify } from "./native";
import { useTariffs } from "./tariffs";
import { toast } from "@/components/Toaster";

const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

/** Ask where to save, then write. Returns the path (or file name in a browser), or null if cancelled. */
export async function saveTextFile(defaultName: string, text: string, ext: { name: string; extensions: string[] }): Promise<string | null> {
  if (!native) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: defaultName });
    a.click();
    URL.revokeObjectURL(url);
    return defaultName;
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const { writeTextFile } = await import("@tauri-apps/plugin-fs");
  const path = await save({ defaultPath: defaultName, filters: [ext] });
  if (!path) return null;
  await writeTextFile(path, text);
  return path;
}

/** Ask for a file and read it as text. Null if cancelled. */
export async function openTextFile(ext: { name: string; extensions: string[] }): Promise<string | null> {
  if (!native) {
    return new Promise((resolve) => {
      const input = Object.assign(document.createElement("input"), { type: "file", accept: ext.extensions.map((e) => `.${e}`).join(",") });
      input.onchange = () => { const f = input.files?.[0]; if (f) void f.text().then(resolve); else resolve(null); };
      input.click();
    });
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const { readTextFile } = await import("@tauri-apps/plugin-fs");
  const path = await open({ multiple: false, directory: false, filters: [ext] });
  if (!path || Array.isArray(path)) return null;
  return readTextFile(path);
}

/* ------------------------------------------------------------------ */
/* App updates                                                         */
/* ------------------------------------------------------------------ */

type Update = Awaited<ReturnType<typeof import("@tauri-apps/plugin-updater").check>>;

interface UpdateState {
  available: { version: string; notes: string; date: string | null } | null;
  dismissed: boolean;
  installing: boolean;
  progress: number | null;
  lastCheck: { at: number; result: string } | null;
  check(): Promise<string>;
  install(): Promise<void>;
  dismiss(): void;
}

let pending: Update = null;

/** App updates work only in a release build that knows its GitHub repository. */
export const updatesEnabled = native && !!REPO;

export const useUpdates = create<UpdateState>((set, get) => ({
  available: null,
  dismissed: false,
  installing: false,
  progress: null,
  lastCheck: null,
  async check() {
    const done = (result: string) => { set({ lastCheck: { at: Date.now(), result } }); return result; };
    if (!updatesEnabled) return done("Automatic updates are only available in installed releases.");
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      pending = await check();
      if (!pending) { set({ available: null }); return done("You have the latest version."); }
      set({ available: { version: pending.version, notes: pending.body ?? "", date: pending.date ?? null }, dismissed: false });
      return done(`Version ${pending.version} is available.`);
    } catch (e) {
      console.warn("Update check failed", e);
      return done("Couldn't check for updates. Are you online?");
    }
  },
  async install() {
    if (!pending || get().installing) return;
    set({ installing: true, progress: 0 });
    let total = 0;
    let got = 0;
    try {
      await pending.downloadAndInstall((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        if (e.event === "Progress") { got += e.data.chunkLength; set({ progress: total ? got / total : null }); }
      });
      // On Windows the installer takes over and closes the app; relaunch elsewhere.
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (e) {
      set({ installing: false, progress: null });
      toast.error(`The update couldn't be installed: ${e instanceof Error ? e.message : String(e)}`);
    }
  },
  dismiss: () => set({ dismissed: true }),
}));

/**
 * At launch and every 24 hours: check for new rates and a new app version. Updates are only
 * offered, never installed without the user's click.
 */
export function useBackgroundChecks(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const run = () => {
      void useTariffs.getState().checkForUpdates((msg) => {
        toast.info(msg);
        void notify("Electricity rates updated", msg);
      });
      void useUpdates.getState().check();
    };
    run();
    const t = setInterval(run, DAY_MS);
    return () => clearInterval(t);
  }, [ready]);
}

/* ------------------------------------------------------------------ */
/* Start with Windows                                                  */
/* ------------------------------------------------------------------ */

export async function autostartEnabled(): Promise<boolean | null> {
  if (!native) return null;
  const { isEnabled } = await import("@tauri-apps/plugin-autostart");
  return isEnabled();
}

export async function setAutostart(on: boolean): Promise<void> {
  const a = await import("@tauri-apps/plugin-autostart");
  if (on) await a.enable(); else await a.disable();
}
