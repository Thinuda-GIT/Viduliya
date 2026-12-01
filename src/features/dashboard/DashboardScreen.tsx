/**
 * Dashboard: today's spend (ticking), the band meter with the next price cliff, the projected
 * bill, running timers, where today's money went by purpose, and quick add.
 */
import { useTranslation } from "react-i18next";
import { AlertTriangle, Calculator, Play, Plus, Square, Zap } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer, YAxis } from "recharts";
import { startTimerOn, stopTimer, useAction, useDevices, useNow, usePricing, usePurposes, useSessions } from "@/app/data";
import { useLive, useRunningWatts } from "@/app/live";
import { native } from "@/app/native";
import { clock, wattsLabel } from "@/app/format";
import { useApp } from "@/app/store";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { Badge } from "@/components/Badge";
import { Button, Input, Skeleton } from "@/components/Form";
import { GlassCard } from "@/components/GlassCard";
import { iconFor } from "@/components/icons";
import { toast } from "@/components/Toaster";
import { breakdown, costIn, dayBounds, sessionWh, type CycleSummary } from "@/core/energy/projections";
import { matchByName, parseQuickAdd } from "@/core/energy/quickadd";
import { effectiveWatts, type Device, type Session } from "@/core/model";
import { domesticAt } from "@/core/tariff/data";
import { useTariffFile } from "@/app/tariffs";
import { blockMarks } from "@/core/tariff/engine";
import { D, formatKwh, formatRs, formatUnits } from "@/core/tariff/money";
import { LogUsageDialog } from "@/features/devices/LogUsageDialog";

export function DashboardScreen() {
  const { t } = useTranslation();
  const devicesQ = useDevices();
  const sessionsQ = useSessions();
  const purposes = usePurposes().data ?? [];
  const now = useNow(1000);
  const { pricer, summary } = usePricing(sessionsQ.data, now);
  const navigate = useApp((s) => s.navigate);
  const category = useApp((s) => s.settings.tariffCategory);
  const [whatIf, setWhatIf] = useState(false);

  const devices = devicesQ.data ?? [];
  const sessions = sessionsQ.data ?? [];
  const today = dayBounds(now);
  const todayTotals = costIn(sessions, pricer, today.start, today.end);
  const running = sessions.filter((s) => s.endedAt === null);
  const live = useRunningWatts(devices, sessions, now);
  const paused = useLive((s) => s.paused);
  const pcMonitor = useApp((s) => s.settings.pcMonitor);
  const rsPerHour = D(live.totalW).div(1000).mul(summary.rateNow);
  const pcDevice = devices.find((d) => d.source === "this_pc" && !d.archived);
  const pcToday = pcDevice ? breakdown(sessions.filter((s) => s.deviceId === pcDevice.id), pricer, today.start, today.end, (s) => s.purposeId) : null;
  const byPurpose = breakdown(sessions, pricer, today.start, today.end, (s) => s.purposeId);

  if (devicesQ.isLoading || sessionsQ.isLoading) {
    return <div className="grid gap-5 pt-2 xl:grid-cols-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-56" />)}</div>;
  }

  return (
    <div className="space-y-5 pt-2">
      <h1 className="text-2xl font-semibold">{t("nav.dashboard")}</h1>

      {devices.length === 0 && (
        <GlassCard className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">{t("dash.addDevicesPrompt")}</p>
          <Button variant="primary" onClick={() => navigate("devices")}><Plus size={16} aria-hidden /> {t("dash.addDevices")}</Button>
        </GlassCard>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {/* Hero: today's spend */}
        <GlassCard title={t("dash.spentToday")} action={<Badge kind="estimated" />}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <AnimatedNumber value={todayTotals.cost.toNumber()} format={formatRs} className="text-5xl font-semibold text-amber" />
              <div className="tnum mt-2 text-sm text-muted">{formatKwh(todayTotals.kwh)} · {formatUnits(todayTotals.kwh)}</div>
            </div>
            <div className="text-right">
              <div className="tnum text-4xl font-semibold text-cyan">{wattsLabel(live.totalW)}</div>
              <div className="tnum text-sm text-muted">{formatRs(rsPerHour)} {t("dash.perHour")} · {formatRs(summary.rateNow)}/kWh {t("dash.now")}</div>
            </div>
          </div>
          <LoadSparkline sessions={sessions} now={now} />
          <div className="tnum flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {pcMonitor && native ? (
              live.pcW !== null ? (
                <span className="flex items-center gap-2">
                  This PC <strong>{wattsLabel(live.pcW)}</strong>
                  <Badge kind={live.pcSource === "battery" ? "measured" : "estimated"} />
                  <span className="text-xs text-muted">{live.pcSource === "battery" ? "on battery" : "plugged in"}</span>
                </span>
              ) : <span className="text-muted">{paused ? "This PC tracking is paused" : "Waiting for the first reading…"}</span>
            ) : <span className="text-xs text-muted">{native ? "This-PC monitor is off (Settings)." : "This-PC power is only available in the desktop app."}</span>}
            {live.timersW > 0 && <span className="flex items-center gap-2">Timers <strong>{wattsLabel(live.timersW)}</strong> <Badge kind="estimated" /></span>}
          </div>
          {pcToday && pcToday.size > 0 && <PcPurposeLine data={pcToday} purposes={purposes} name={pcDevice!.name} />}
        </GlassCard>

        <ProjectedBill summary={summary} />
      </div>

      {category === "domestic" && <BandMeter summary={summary} />}

      {running.length > 0 && <ActiveTimers running={running} devices={devices} now={now} pricer={pricer} />}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <GlassCard title={t("dash.moneyToday")}>
          {byPurpose.size === 0 ? (
            <p className="py-10 text-center text-sm text-muted">{t("dash.nothingToday")}</p>
          ) : (
            <PurposeDonut data={[...byPurpose].map(([id, v]) => {
              const p = purposes.find((x) => x.id === id);
              return { name: p?.name ?? "Other", color: p?.color ?? "#94A3B8", cost: v.cost.toNumber(), kwh: v.kwh };
            })} />
          )}
        </GlassCard>
        <QuickAdd devices={devices.filter((d) => !d.archived && d.source !== "this_pc")} running={running} onWhatIf={() => setWhatIf(true)} />
      </div>

      {whatIf && <LogUsageDialog open mode="whatif" onClose={() => setWhatIf(false)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */

/** "This PC used 0.31 kWh today: Work 62%, Entertainment 30%, Idle 8%." */
function PcPurposeLine({ data, purposes, name }: { data: Map<number, { kwh: number }>; purposes: { id: number; name: string }[]; name: string }) {
  const total = [...data.values()].reduce((s, v) => s + v.kwh, 0);
  const parts = [...data].sort((a, b) => b[1].kwh - a[1].kwh)
    .map(([id, v]) => `${purposes.find((p) => p.id === id)?.name ?? "Other"} ${Math.round((v.kwh / total) * 100)}%`);
  return <p className="tnum mt-2 text-sm text-muted">{name} used <strong className="text-fg">{formatKwh(total)}</strong> today: {parts.join(", ")}.</p>;
}

/** Last 5 minutes of load: live This-PC samples plus running timers and schedules. */
function LoadSparkline({ sessions, now }: { sessions: Session[]; now: number }) {
  const samples = useLive((s) => s.samples);
  const pcIds = useDevices().data?.filter((d) => d.source === "this_pc").map((d) => d.id) ?? [];
  const data = useMemo(() => {
    const out: { t: number; w: number }[] = [];
    const step = 4000;
    const t0 = Math.floor(now / step) * step;
    let si = 0;
    for (let t = t0 - 300_000; t <= t0; t += step) {
      while (si + 1 < samples.length && samples[si + 1].ts <= t) si++;
      const pc = samples[si] && samples[si].ts <= t && t - samples[si].ts < 10_000 ? samples[si].watts : 0;
      const timers = sessions.reduce((w, s) => (!pcIds.includes(s.deviceId) && s.startedAt <= t && (s.endedAt ?? Infinity) > t ? w + s.avgW : w), 0);
      out.push({ t, w: pc + timers });
    }
    return out;
  }, [sessions, samples, Math.floor(now / 4000), pcIds.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="my-4 h-16" role="img" aria-label="Load over the last five minutes">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="loadFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#22D3EE" stopOpacity={0.5} />
              <stop offset="1" stopColor="#22D3EE" stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={[0, (max: number) => Math.max(10, max * 1.2)]} />
          <Area type="monotone" dataKey="w" stroke="#22D3EE" strokeWidth={2} fill="url(#loadFill)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function ProjectedBill({ summary: s }: { summary: CycleSummary }) {
  const { t } = useTranslation();
  const fmtDay = (ms: number) => new Date(ms + 330 * 60_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <GlassCard title={t("dash.projectedBill")} action={<Badge kind="estimated" />}>
      <AnimatedNumber value={s.projectedBill.total.toNumber()} format={formatRs} className="text-4xl font-semibold text-amber" />
      <p className="tnum mt-1 text-sm text-muted">
        {formatUnits(s.projectedKwh)} by {fmtDay(s.end - 1)} · {formatRs(s.avgRate)}/unit on average
      </p>
      <dl className="tnum mt-4 grid grid-cols-3 gap-2 text-sm">
        <div><dt className="text-xs text-muted">Energy</dt><dd>{formatRs(s.projectedBill.energy)}</dd></div>
        <div><dt className="text-xs text-muted">Fixed</dt><dd>{formatRs(s.projectedBill.fixed)}</dd></div>
        <div><dt className="text-xs text-muted">SSCL</dt><dd>{formatRs(s.projectedBill.levy)}</dd></div>
      </dl>
      <p className="tnum mt-3 text-xs text-muted">
        Cycle {fmtDay(s.start)} – {fmtDay(s.end - 1)} · {Math.ceil(s.daysLeft)} days left · {formatUnits(s.dailyAvgKwh)} a day so far
      </p>
      {s.cliffAhead && (
        <p className="mt-3 flex gap-2 rounded-xl border border-rose/40 bg-rose/10 p-3 text-sm">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose" aria-hidden />
          <span>
            At this pace you'll pass <strong>{s.cliffAhead.cliff} units</strong>. Every unit this month is then charged at the higher band,
            so the bill would be <strong className="tnum">{formatRs(s.cliffAhead.extra)}</strong> more than staying at {s.cliffAhead.cliff} units.
          </span>
        </p>
      )}
      <p className="mt-3 text-xs text-faint">Tracked devices only. Your meter will read higher if some devices aren't tracked.</p>
    </GlassCard>
  );
}

function BandMeter({ summary: s }: { summary: CycleSummary }) {
  const { t } = useTranslation();
  const tariff = domesticAt(useTariffFile());
  const marks = blockMarks(tariff, s.limitScale);
  const top = Math.max(marks[marks.length - 1] * 1.15, s.projectedKwh * 1.1, 10);
  const pct = (u: number) => `${Math.min(100, (u / top) * 100)}%`;
  return (
    <GlassCard title={t("dash.cycleUnits")} action={<Badge kind="estimated" />}>
      <div className="tnum mb-3 flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span><strong className="text-2xl">{formatUnits(s.ctdKwh)}</strong> <span className="text-muted">so far · projected {formatUnits(s.projectedKwh)}</span></span>
        {s.nextCliff ? (
          <span className={s.nextCliff.units < 10 ? "font-semibold text-rose" : "text-muted"}>
            {t("dash.toCliff", { units: formatUnits(s.nextCliff.units), cliff: s.nextCliff.cliff })}
          </span>
        ) : <span className="text-muted">Above the last price cliff</span>}
      </div>
      <div className="relative h-4 rounded-full bg-surface-strong" role="meter" aria-valuemin={0} aria-valuemax={Math.round(top)} aria-valuenow={Math.round(s.ctdKwh)} aria-label="Units used this cycle">
        <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-cyan to-amber" style={{ width: pct(s.ctdKwh) }} />
        <div className="absolute -inset-y-1 w-0.5 rounded bg-fg/70" style={{ left: pct(s.projectedKwh) }} title="Projected" />
        {marks.map((m) => (
          <div key={m} className={`absolute -inset-y-1 w-px ${[60, 180].some((c) => Math.abs(c * s.limitScale - m) < 1e-9) ? "bg-rose" : "bg-line"}`} style={{ left: pct(m) }} />
        ))}
      </div>
      <div className="tnum relative mt-2 h-4 text-[11px] text-muted">
        {marks.map((m) => (
          <span key={m} className={`absolute -translate-x-1/2 ${[60, 180].some((c) => Math.abs(c * s.limitScale - m) < 1e-9) ? "font-semibold text-rose" : ""}`} style={{ left: pct(m) }}>{Math.round(m)}</span>
        ))}
      </div>
      <p className="mt-2 text-xs text-faint">Red marks are price cliffs: crossing one re-prices every unit in the month. The white tick is the projection.</p>
    </GlassCard>
  );
}

function ActiveTimers({ running, devices, now, pricer }: { running: Session[]; devices: Device[]; now: number; pricer: ReturnType<typeof usePricing>["pricer"] }) {
  const { t } = useTranslation();
  const act = useAction();
  return (
    <GlassCard title={t("dash.runningNow")}>
      <div className="flex flex-wrap gap-3">
        {running.map((s) => {
          const d = devices.find((x) => x.id === s.deviceId);
          const Icon = iconFor(d?.icon ?? "zap");
          const overdue = d && now - s.startedAt > d.maxSessionHours * 3_600_000;
          return (
            <div key={s.id} className={`tnum flex items-center gap-3 rounded-xl border px-3 py-2 ${overdue ? "border-rose/40 bg-rose/10" : "border-cyan/40 bg-cyan/10"}`}>
              <Icon size={18} className="text-cyan" aria-hidden />
              <div className="text-sm">
                <div className="font-medium">{d?.name}{overdue && <span className="ml-2 text-xs text-rose">Forgot to stop?</span>}</div>
                <div className="text-xs text-muted">{clock(now - s.startedAt)} · {formatRs(pricer.price(s).avgCost)}</div>
              </div>
              <Button aria-label={`Stop ${d?.name}`} onClick={() => act(stopTimer(s), `${d?.name} stopped · ${formatKwh(sessionWh(s, Date.now()) / 1000)}`)}><Square size={14} /></Button>
            </div>
          );
        })}
      </div>
    </GlassCard>
  );
}

function PurposeDonut({ data }: { data: { name: string; color: string; cost: number; kwh: number }[] }) {
  const total = data.reduce((s, d) => s + d.cost, 0);
  const sorted = [...data].sort((a, b) => b.cost - a.cost);
  return (
    <div className="flex items-center gap-4">
      <div className="h-44 w-44 shrink-0" role="img" aria-label="Today's cost by purpose">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={sorted} dataKey="cost" nameKey="name" innerRadius="62%" outerRadius="100%" stroke="var(--base)" strokeWidth={2} isAnimationActive={false}>
              {sorted.map((d) => <Cell key={d.name} fill={d.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="tnum flex-1 space-y-1.5 text-sm">
        {sorted.map((d) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.color }} aria-hidden />
            <span className="flex-1 truncate">{d.name}</span>
            <span className="text-muted">{total > 0 ? Math.round((d.cost / total) * 100) : 0}%</span>
            <span className="w-24 text-right">{formatRs(d.cost)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function QuickAdd({ devices, running, onWhatIf }: { devices: Device[]; running: Session[]; onWhatIf(): void }) {
  const { t } = useTranslation();
  const act = useAction();
  const [text, setText] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const q = parseQuickAdd(text);
    if (!q) return toast.error('Try a device and a duration, like "Laptop 2h" or "Fan 30 min".');
    const d = matchByName(q.query, devices);
    if (!d) return toast.error(`No device called "${q.query}". Add it on the Devices screen first.`);
    const endedAt = Date.now();
    const startedAt = endedAt - q.minutes * 60_000;
    const avgW = effectiveWatts(d);
    await act((r) => r.createSession({
      deviceId: d.id, purposeId: d.defaultPurposeId ?? 1, startedAt, endedAt, avgW,
      energyWh: (avgW * (endedAt - startedAt)) / 3_600_000, source: "manual", measured: false, note: null,
      scheduleId: null, scheduleDate: null,
    }), `Logged ${d.name} for ${q.minutes} min · ${formatKwh((avgW * q.minutes) / 60 / 1000)}`);
    setText("");
  };
  const runningIds = new Set(running.map((s) => s.deviceId));
  return (
    <GlassCard title={t("dash.quickAdd")} action={<Button onClick={onWhatIf}><Calculator size={15} aria-hidden /> {t("common.whatIf")}</Button>}>
      <form onSubmit={submit} className="flex gap-2">
        <Input aria-label="Quick add" placeholder={t("dash.quickAddHint")} value={text} onChange={(e) => setText(e.target.value)} disabled={!devices.length} />
        <Button type="submit" variant="primary" disabled={!text.trim()}>{t("common.add")}</Button>
      </form>
      <p className="mt-2 text-xs text-faint">Logs usage that ended just now, using the device's default purpose.</p>
      {devices.length > 0 && (
        <>
          <div className="mt-4 mb-2 text-xs font-medium text-muted">{t("dash.startTimer")}</div>
          <div className="flex flex-wrap gap-2">
            {devices.slice(0, 8).map((d) => {
              const Icon = iconFor(d.icon);
              const on = runningIds.has(d.id);
              return (
                <Button key={d.id} disabled={on} onClick={() => act(startTimerOn(d), `${d.name} timer started`)} title={on ? "Already running" : `Start ${d.name}`}>
                  <Icon size={15} aria-hidden /> {d.name} {on ? <Zap size={13} className="text-cyan" aria-label="running" /> : <Play size={12} aria-hidden />}
                </Button>
              );
            })}
          </div>
        </>
      )}
    </GlassCard>
  );
}
