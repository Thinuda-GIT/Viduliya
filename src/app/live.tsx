/**
 * Live This-PC data and background duties:
 *  - useLiveSamples: keeps the last 5 minutes of power samples (main and mini windows).
 *  - usePcMonitor: (main window) pushes config to Rust, ensures the "This PC" device exists,
 *    and stores each completed minute as pc_minutes + a pc_monitor session.
 *  - <TrayUpdater/>: tray tooltip and timer menu; handles timer toggles from the tray.
 *  - <Notifier/>: forgotten timers, price cliffs ahead, the daily summary, the tray note.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { costIn, dayBounds } from "@/core/energy/projections";
import { purposeForMinute } from "@/core/energy/insights";
import type { Device, PcMinute } from "@/core/model";
import { D, formatKwh, formatRs } from "@/core/tariff/money";
import { toast } from "@/components/Toaster";
import { getRepo } from "@/db";
import { startTimerOn, stopTimer, useAction, useDevices, useNow, usePricing, useSessions } from "./data";
import { wattsLabel } from "./format";
import * as nat from "./native";
import { defaultProfile, useApp } from "./store";

const WINDOW_MS = 5 * 60_000;

interface LiveState {
  samples: nat.PowerSample[];
  paused: boolean;
  hasBattery: boolean | null;
  push(s: nat.PowerSample): void;
  set(p: Partial<LiveState>): void;
}

export const useLive = create<LiveState>((set) => ({
  samples: [],
  paused: false,
  hasBattery: null,
  push: (s) => set((st) => ({ samples: [...st.samples.filter((x) => x.ts > s.ts - WINDOW_MS), s] })),
  set: (p) => set(p),
}));

/** The latest sample if it is fresh (< 10 s old), else null. */
export function latestSample(now = Date.now()): nat.PowerSample | null {
  const s = useLive.getState().samples.at(-1);
  return s && now - s.ts < 10_000 ? s : null;
}

/** Subscribe to power samples and seed the last 5 minutes. */
export function useLiveSamples() {
  useEffect(() => {
    if (!nat.native) return;
    void (async () => {
      const st = await nat.powerStatus();
      if (st) useLive.getState().set({ paused: st.paused, hasBattery: st.hasBattery });
      const recent = await nat.recentSamples(Date.now() - WINDOW_MS);
      // Merge with anything that arrived meanwhile.
      const have = useLive.getState().samples;
      const last = recent.at(-1)?.ts ?? 0;
      useLive.getState().set({ samples: [...recent, ...have.filter((x) => x.ts > last)] });
    })();
  }, []);
  nat.useNativeEvent<nat.PowerSample>("power-sample", (s) => useLive.getState().push(s));
  nat.useNativeEvent<boolean>("tracking-paused", (p) => useLive.getState().set({ paused: p }));
}

/** Main window only: configure the sampler and persist completed minutes. */
export function usePcMonitor() {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const ready = useApp((s) => s.ready);
  const qc = useQueryClient();

  // Detect laptop/desktop once.
  useEffect(() => {
    if (!nat.native || !ready || settings.pcProfile) return;
    void nat.powerStatus().then((st) => st && setSetting("pcProfile", defaultProfile(st.hasBattery ? "laptop" : "desktop")));
  }, [ready, settings.pcProfile, setSetting]);

  // Push config to Rust whenever it changes.
  useEffect(() => {
    if (!nat.native || !ready || !settings.pcProfile) return;
    void nat.setPowerConfig({
      enabled: settings.pcMonitor, profile: settings.pcProfile, foreground: settings.foregroundTracking, closeToTray: settings.closeToTray,
    });
  }, [ready, settings.pcMonitor, settings.pcProfile, settings.foregroundTracking, settings.closeToTray]);

  // Ensure the "This PC" device exists while monitoring.
  useEffect(() => {
    if (!nat.native || !ready || !settings.pcMonitor || !settings.pcProfile) return;
    void ensurePcDevice(settings.pcProfile.kind, settings.pcProfile.loadW).then((created) => { if (created) void qc.invalidateQueries(); });
  }, [ready, settings.pcMonitor, settings.pcProfile, qc]);

  // Persist each completed minute.
  const refresh = useRef<ReturnType<typeof setTimeout>>(undefined);
  nat.useNativeEvent<PcMinute>("power-minute", (m) => void (async () => {
      try {
        const repo = await getRepo();
        const [devices, rules, purposes] = await Promise.all([repo.listDevices(), repo.listAppRules(), repo.listPurposes()]);
        const pc = devices.find((d) => d.source === "this_pc" && !d.archived);
        if (!pc) return;
        const fallback = pc.defaultPurposeId ?? purposes[0].id;
        await repo.recordPcMinute(m, pc.id, purposeForMinute(m, rules, purposes, fallback));
        clearTimeout(refresh.current);
        refresh.current = setTimeout(() => void qc.invalidateQueries({ queryKey: ["sessions"] }), 500);
      } catch (e) {
        console.warn("Could not save PC minute", e);
      }
  })());
}

/** Create the "This PC" device if missing. Returns true if created. */
async function ensurePcDevice(kind: "laptop" | "desktop", loadW: number): Promise<boolean> {
  const repo = await getRepo();
  const devices = await repo.listDevices();
  if (devices.some((d) => d.source === "this_pc")) return false;
  const work = (await repo.listPurposes()).find((p) => p.name === "Work" && p.isDefault);
  await repo.createDevice({
    name: "This PC", icon: kind === "laptop" ? "laptop" : "monitor", category: "Computing", defaultPurposeId: work?.id ?? null,
    room: null, ratedW: loadW, standbyW: 0, dutyCycle: 1, source: "this_pc", maxSessionHours: 24,
  });
  return true;
}

/* ------------------------------------------------------------------ */

/** Watts running right now: live PC watts + running timers (excluding the PC device). */
export function useRunningWatts(devices: Device[] | undefined, sessions: ReturnType<typeof useSessions>["data"], now: number) {
  useLive((s) => s.samples.at(-1)?.ts); // re-render on new samples
  const pcIds = new Set((devices ?? []).filter((d) => d.source === "this_pc").map((d) => d.id));
  const timersW = (sessions ?? []).filter((s) => s.endedAt === null && !pcIds.has(s.deviceId)).reduce((w, s) => w + s.avgW, 0);
  const pc = latestSample(now);
  return { pcW: pc?.watts ?? null, pcSource: pc?.source ?? null, timersW, totalW: (pc?.watts ?? 0) + timersW };
}

export function TrayUpdater() {
  const now = useNow(5000);
  const devices = useDevices().data;
  const sessions = useSessions().data;
  const { pricer, summary } = usePricing(sessions, now);
  const { totalW } = useRunningWatts(devices, sessions, now);
  const act = useAction();

  useEffect(() => {
    if (!nat.native) return;
    const today = dayBounds(now);
    const spent = costIn(sessions ?? [], pricer, today.start, today.end).cost;
    const perHour = D(totalW).div(1000).mul(summary.rateNow);
    const running = new Set((sessions ?? []).filter((s) => s.endedAt === null).map((s) => s.deviceId));
    const timers = (devices ?? []).filter((d) => !d.archived && d.source !== "this_pc").slice(0, 12)
      .map((d) => ({ deviceId: d.id, name: d.name, running: running.has(d.id) }));
    void nat.setTrayStatus(`Viduli • ${wattsLabel(totalW)} • ${formatRs(perHour)}/h • Today ${formatRs(spent)}`, timers);
  }, [now, devices, sessions, pricer, summary, totalW]);

  // Start/stop timers from the tray menu.
  const latest = useRef({ devices, sessions });
  latest.current = { devices, sessions };
  nat.useNativeEvent<number>("tray-toggle-timer", (id) => {
    const d = latest.current.devices?.find((x) => x.id === id);
    if (!d) return;
    const run = latest.current.sessions?.find((s) => s.deviceId === id && s.endedAt === null);
    if (run) void act(stopTimer(run), `${d.name} stopped`);
    else void act(startTimerOn(d), `${d.name} timer started`);
  });
  return null;
}

export function Notifier() {
  const now = useNow(60_000);
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const devices = useDevices().data;
  const sessions = useSessions().data;
  const { pricer, summary } = usePricing(sessions, now);

  // "Still running in the tray" note, once.
  nat.useNativeEvent("hidden-to-tray", () => {
    const s = useApp.getState().settings;
    if (s.trayNoteShown) return;
    void nat.notify("Viduli is still running", "It keeps tracking from the tray. Right-click the tray icon to quit, or turn this off in Settings.");
    useApp.getState().setSetting("trayNoteShown", true);
  });

  useEffect(() => {
    if (!settings.notifications || !nat.native || !sessions || !devices) return;
    const sent = new Set(settings.notified);
    const fresh: string[] = [];
    const send = (key: string, title: string, body: string) => {
      if (sent.has(key)) return;
      fresh.push(key);
      void nat.notify(title, body);
    };

    for (const s of sessions.filter((x) => x.endedAt === null)) {
      const d = devices.find((x) => x.id === s.deviceId);
      if (d && d.source !== "this_pc" && now - s.startedAt > d.maxSessionHours * 3_600_000) {
        send(`timer:${s.id}`, `${d.name} is still running`, `The timer has run for over ${d.maxSessionHours} h. Forgot to stop it? Open Viduli to stop or edit it.`);
      }
    }
    if (summary.cliffAhead) {
      send(`cliff:${summary.start}:${summary.cliffAhead.cliff}`, "Price cliff ahead",
        `At this pace you'll pass ${summary.cliffAhead.cliff} units this cycle. That adds about ${formatRs(summary.cliffAhead.extra)} compared with staying at ${summary.cliffAhead.cliff}.`);
    }
    if (settings.dailySummaryAt) {
      const local = new Date(now + 330 * 60_000).toISOString();
      const date = local.slice(0, 10);
      if (local.slice(11, 16) >= settings.dailySummaryAt) {
        const today = dayBounds(now);
        const t = costIn(sessions, pricer, today.start, today.end);
        send(`daily:${date}`, "Today's electricity", `${formatRs(t.cost)} · ${formatKwh(t.kwh)} so far. Projected bill ${formatRs(summary.projectedBill.total)}.`);
      }
    }
    if (fresh.length) setSetting("notified", [...settings.notified, ...fresh].slice(-300));
  }, [now, settings.notifications, settings.dailySummaryAt, sessions, devices, summary, pricer]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}

/** Shows a toast once when a calibration or sampler is unavailable outside Tauri. */
export function warnIfBrowser(feature: string) {
  if (!nat.native) toast.info(`${feature} needs the desktop app.`);
}
