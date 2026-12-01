/**
 * Data hooks: TanStack Query reads over the repository, actions that write and refresh, and
 * the pricing context (cycle summary + session pricer) derived from settings and tariffs.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { effectiveWatts, type Device, type Session } from "@/core/model";
import { makePricer, summarizeCycle, type PricingSettings } from "@/core/energy/projections";
import { planScheduleSessions } from "@/core/energy/schedules";
import { meteredCycleToDate } from "@/core/energy/insights";
import { ssclOf } from "@/core/tariff/data";
import { useTariffFile } from "./tariffs";
import { toast } from "@/components/Toaster";
import { getRepo } from "@/db";
import type { Repo } from "@/db/repo";
import { useApp } from "./store";

const HISTORY_DAYS = 400;

export function useDevices() {
  return useQuery({ queryKey: ["devices"], queryFn: async () => (await getRepo()).listDevices() });
}
export function usePurposes() {
  return useQuery({ queryKey: ["purposes"], queryFn: async () => (await getRepo()).listPurposes() });
}
export function useSchedules() {
  return useQuery({ queryKey: ["schedules"], queryFn: async () => (await getRepo()).listSchedules() });
}
/** Sessions overlapping the last ~13 months (enough for this and last cycle and history). */
export function useSessions() {
  return useQuery({
    queryKey: ["sessions"],
    queryFn: async () => (await getRepo()).listSessions({ from: Date.now() - HISTORY_DAYS * 86_400_000 }),
  });
}

export function useMeterReadings() {
  return useQuery({ queryKey: ["meterReadings"], queryFn: async () => (await getRepo()).listMeterReadings() });
}

/** Current time, re-rendering every `intervalMs` (used for ticking counters). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Pricing settings from the user's settings and the tariff file (never hard-coded). */
export function usePricingSettings(): PricingSettings {
  const s = useApp((x) => x.settings);
  const file = useTariffFile();
  return useMemo(() => ({
    cycleDay: s.cycleDay,
    category: s.tariffCategory,
    levy: { rate: ssclOf(file)?.rate ?? 0, on: s.ssclOn },
    prorateBy30: s.prorateBy30,
  }), [s.cycleDay, s.tariffCategory, s.ssclOn, s.prorateBy30, file]);
}

/** Pricing context at `now`: the current cycle's summary and a pricer for any session. */
export function usePricing(sessions: Session[] | undefined, now: number) {
  const base = usePricingSettings();
  const file = useTariffFile();
  const readings = useMeterReadings().data;
  return useMemo(() => {
    const list = sessions ?? [];
    // Section 4.4: cycle-to-date is metered when meter readings cover the cycle.
    const ps: PricingSettings = readings?.length
      ? { ...base, meteredCtd: (start, end, at) => meteredCycleToDate(readings, list, start, end, at) }
      : base;
    const pricer = makePricer(list, now, ps, file.tariffs);
    return { pricer, summary: summarizeCycle(list, now, ps, file.tariffs), settings: ps };
  }, [sessions, now, base, readings, file]);
}

/** Run a write against the repository, refresh every query, and toast success or failure. */
export function useAction() {
  const qc = useQueryClient();
  return useCallback(
    async <T,>(fn: (repo: Repo) => Promise<T>, success?: string): Promise<T | undefined> => {
      try {
        const r = await fn(await getRepo());
        await qc.invalidateQueries();
        if (success) toast.success(success);
        return r;
      } catch (e) {
        console.error(e);
        toast.error(`Something went wrong: ${e instanceof Error ? e.message : String(e)}`);
        return undefined;
      }
    },
    [qc],
  );
}

/** Start a live timer: only started_at is stored, so it survives restarts and sleep. */
export function startTimerOn(device: Device, purposeId?: number) {
  return (repo: Repo) =>
    repo.createSession({
      deviceId: device.id, purposeId: purposeId ?? device.defaultPurposeId ?? 1, startedAt: Date.now(), endedAt: null,
      avgW: effectiveWatts(device), energyWh: null, source: "timer", measured: false, note: null,
      scheduleId: null, scheduleDate: null,
    });
}

/** Stop a running timer and store its energy. */
export function stopTimer(s: Session) {
  return (repo: Repo) => {
    const endedAt = Math.max(Date.now(), s.startedAt);
    return repo.updateSession(s.id, { endedAt, energyWh: (s.avgW * (endedAt - s.startedAt)) / 3_600_000 });
  };
}

/** Generate sessions for schedules every minute (and on start, to catch up). */
export function useScheduleRunner() {
  const qc = useQueryClient();
  useEffect(() => {
    let stopped = false;
    const run = async () => {
      try {
        const repo = await getRepo();
        const [schedules, devices, keys] = await Promise.all([repo.listSchedules(), repo.listDevices(), repo.scheduleKeys()]);
        const plan = planScheduleSessions(schedules, devices, keys, Date.now());
        for (const s of plan) if (!stopped) await repo.createSession(s);
        if (plan.length) await qc.invalidateQueries({ queryKey: ["sessions"] });
      } catch (e) {
        console.warn("Schedule run failed", e);
      }
    };
    void run();
    const t = setInterval(run, 60_000);
    return () => { stopped = true; clearInterval(t); };
  }, [qc]);
}

/** Expose a way for any component to request schedule regeneration right away. */
export async function runSchedulesNow(qc: ReturnType<typeof useQueryClient>) {
  const repo = await getRepo();
  const [schedules, devices, keys] = await Promise.all([repo.listSchedules(), repo.listDevices(), repo.scheduleKeys()]);
  for (const s of planScheduleSessions(schedules, devices, keys, Date.now())) await repo.createSession(s);
  await qc.invalidateQueries();
}
