/**
 * Tray mini-window (about 320 × 420): live meter, today's spend and running timers.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Maximize2, Square } from "lucide-react";
import { useEffect } from "react";
import { stopTimer, useAction, useDevices, useNow, usePricing, useSessions } from "@/app/data";
import { clock, wattsLabel } from "@/app/format";
import { useLive, useLiveSamples, useRunningWatts } from "@/app/live";
import { showMain } from "@/app/native";
import { useApp } from "@/app/store";
import { useTariffs } from "@/app/tariffs";
import { Aurora } from "@/components/Aurora";
import { Badge } from "@/components/Badge";
import { iconFor } from "@/components/icons";
import { costIn, dayBounds } from "@/core/energy/projections";
import { D, formatRs } from "@/core/tariff/money";

export function MiniApp() {
  const init = useApp((s) => s.init);
  const qc = useQueryClient();
  useEffect(() => { void useTariffs.getState().init().then(init); }, [init]);
  useLiveSamples();
  // The main window writes data; refresh ours every few seconds.
  useEffect(() => {
    const t = setInterval(() => void qc.invalidateQueries(), 5000);
    return () => clearInterval(t);
  }, [qc]);

  const now = useNow(1000);
  const devices = useDevices().data ?? [];
  const sessions = useSessions().data ?? [];
  const { pricer, summary } = usePricing(sessions, now);
  const live = useRunningWatts(devices, sessions, now);
  const paused = useLive((s) => s.paused);
  const act = useAction();
  const today = dayBounds(now);
  const spent = costIn(sessions, pricer, today.start, today.end).cost;
  const running = sessions.filter((s) => s.endedAt === null);

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[20px] border border-line">
      <Aurora />
      <header data-tauri-drag-region className="flex items-center justify-between px-4 pt-3">
        <span data-tauri-drag-region className="flex items-center gap-2 text-sm font-semibold"><img src="/icon.svg" alt="" className="h-4 w-4" /> Viduli</span>
        <button onClick={() => void showMain()} className="rounded-lg p-1.5 text-muted hover:bg-surface-strong hover:text-fg" aria-label="Open Viduli"><Maximize2 size={15} /></button>
      </header>

      <section className="glass m-3 p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted uppercase">Now</span>
          {live.pcSource && <Badge kind={live.pcSource === "battery" ? "measured" : "estimated"} />}
        </div>
        <div className="tnum mt-1 text-4xl font-semibold text-cyan">{wattsLabel(live.totalW)}</div>
        <div className="tnum text-sm text-muted">{formatRs(D(live.totalW).div(1000).mul(summary.rateNow))} per hour</div>
        <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
          <span className="text-sm text-muted">Today</span>
          <span className="tnum text-2xl font-semibold text-amber">{formatRs(spent)}</span>
        </div>
        {paused && <p className="mt-2 text-xs text-rose">Tracking is paused.</p>}
      </section>

      <section className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div className="mb-2 px-1 text-xs text-muted uppercase">Running timers</div>
        {running.length === 0 ? (
          <p className="px-1 text-sm text-faint">None. Start one from the tray menu or the app.</p>
        ) : (
          <ul className="space-y-2">
            {running.map((s) => {
              const d = devices.find((x) => x.id === s.deviceId);
              const Icon = iconFor(d?.icon ?? "zap");
              return (
                <li key={s.id} className="tnum flex items-center gap-2 rounded-xl border border-cyan/30 bg-cyan/10 px-3 py-2 text-sm">
                  <Icon size={16} className="text-cyan" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{d?.name}</span>
                  <span className="text-xs text-muted">{clock(now - s.startedAt)}</span>
                  <button aria-label={`Stop ${d?.name}`} onClick={() => act(stopTimer(s))} className="rounded-lg p-1 hover:bg-surface-strong"><Square size={13} /></button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
