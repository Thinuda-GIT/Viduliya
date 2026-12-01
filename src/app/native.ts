/**
 * Thin, typed bridge to the Rust side. Every function is a safe no-op outside Tauri, so the
 * UI still runs in a plain browser (where This-PC power simply isn't available).
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import type { PcMinute } from "@/core/model";
import type { PcProfile } from "./store";

export const native = isTauri();

/** One 2-second sample from the Rust sampler. */
export interface PowerSample {
  ts: number;
  watts: number;
  source: "battery" | "estimated";
  cpuPct: number;
  onBattery: boolean;
  charging: boolean;
  process?: string;
  idleSecs?: number;
}

export interface PowerStatus {
  hasBattery: boolean;
  suggestedKind: "laptop" | "desktop" | null;
  paused: boolean;
  latest: PowerSample | null;
}

export async function powerStatus(): Promise<PowerStatus | null> {
  return native ? invoke<PowerStatus>("power_status") : null;
}

export async function setPowerConfig(c: { enabled: boolean; profile: PcProfile; foreground: boolean; closeToTray: boolean }) {
  if (!native) return;
  await invoke("set_power_config", {
    config: {
      enabled: c.enabled,
      foreground: c.foreground,
      closeToTray: c.closeToTray,
      profile: {
        kind: c.profile.kind, idleW: c.profile.idleW, loadW: c.profile.loadW,
        monitorW: c.profile.monitorW, chargerEfficiency: c.profile.chargerEfficiency,
      },
    },
  });
}

export async function recentSamples(sinceMs: number): Promise<PowerSample[]> {
  return native ? invoke<PowerSample[]>("recent_samples", { sinceMs }) : [];
}

export async function setTrackingPaused(paused: boolean) {
  if (native) await invoke("set_tracking_paused", { paused });
}

export async function runLoadTest(seconds: number) {
  if (native) await invoke("run_load_test", { seconds });
}
export async function stopLoadTest() {
  if (native) await invoke("stop_load_test");
}

export async function setTrayStatus(tooltip: string, timers: { deviceId: number; name: string; running: boolean }[]) {
  if (native) await invoke("set_tray_status", { tooltip, timers });
}

export async function showMain() {
  if (native) await invoke("show_main");
}

/** Listen to a Rust event; returns an unsubscribe function. */
export async function on<T>(event: string, cb: (payload: T) => void): Promise<() => void> {
  if (!native) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  return listen<T>(event, (e) => cb(e.payload));
}

export type MinuteEvent = Omit<PcMinute, "idle"> & { idle: boolean };

/** Send an OS notification (asks for permission the first time). */
export async function notify(title: string, body: string): Promise<boolean> {
  if (!native) return false;
  const n = await import("@tauri-apps/plugin-notification");
  let ok = await n.isPermissionGranted();
  if (!ok) ok = (await n.requestPermission()) === "granted";
  if (ok) n.sendNotification({ title, body });
  return ok;
}

/** True in the tray mini-window (set by the Rust side before the page loads). */
export const isMiniWindow = (): boolean => (window as unknown as { __VIDULI_MINI__?: boolean }).__VIDULI_MINI__ === true;

/**
 * Subscribe to a Rust event for the lifetime of a component. Safe under React StrictMode:
 * if the component unmounts before listen() resolves, the listener is removed as soon as
 * it exists, so a handler is never registered twice.
 */
export function useNativeEvent<T>(event: string, handler: (payload: T) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    let un: (() => void) | undefined;
    void on<T>(event, (p) => ref.current(p)).then((f) => {
      if (cancelled) f();
      else un = f;
    });
    return () => {
      cancelled = true;
      un?.();
    };
  }, [event]);
}
