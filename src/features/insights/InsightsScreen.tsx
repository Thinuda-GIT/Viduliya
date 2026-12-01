/**
 * Insights: a date range; daily cost by purpose; top devices; hour × weekday heatmap; this
 * cycle vs. last; tracked vs. metered with meter readings; plain-language tips.
 */
import { Lightbulb, Plus, Trash } from "lucide-react";
import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAction, useDevices, useMeterReadings, useNow, usePricing, usePurposes, useSessions } from "@/app/data";
import { dateOf, dayLabel, msOf, timeOf } from "@/app/format";
import { Badge } from "@/components/Badge";
import { Button, Field, Input, Skeleton } from "@/components/Form";
import { GlassCard } from "@/components/GlassCard";
import { Segmented } from "@/components/Segmented";
import { toast } from "@/components/Toaster";
import { costIn, cycleBounds } from "@/core/energy/projections";
import { dailyByPurpose, heatmap, meteredForCycle, tips, totalsBy, trackedKwh } from "@/core/energy/insights";
import { WEEKDAY_LABELS } from "@/core/energy/schedules";
import { D, formatKwh, formatRs, formatUnits } from "@/core/tariff/money";
import { useApp } from "@/app/store";

type RangeKey = "cycle" | "last" | "7" | "30" | "custom";
const DAY = 86_400_000;

export function InsightsScreen() {
  const now = useNow(30_000);
  const sessionsQ = useSessions();
  const sessions = sessionsQ.data ?? [];
  const devices = useDevices().data ?? [];
  const purposes = usePurposes().data ?? [];
  const readings = useMeterReadings().data ?? [];
  const cycleDay = useApp((s) => s.settings.cycleDay);
  const { pricer, summary } = usePricing(sessionsQ.data, now);

  const [range, setRange] = useState<RangeKey>("cycle");
  const [cFrom, setCFrom] = useState(dateOf(now - 13 * DAY));
  const [cTo, setCTo] = useState(dateOf(now));

  const cur = cycleBounds(now, cycleDay);
  const last = cycleBounds(cur.start - 1, cycleDay);
  const [from, to] = useMemo((): [number, number] => {
    switch (range) {
      case "cycle": return [cur.start, Math.min(now, cur.end)];
      case "last": return [last.start, last.end];
      case "7": return [msOf(dateOf(now - 6 * DAY), "00:00"), now];
      case "30": return [msOf(dateOf(now - 29 * DAY), "00:00"), now];
      default: return [msOf(cFrom, "00:00"), Math.min(now, msOf(cTo, "00:00") + DAY)];
    }
  }, [range, cur.start, cur.end, last.start, last.end, now, cFrom, cTo]);

  const totals = costIn(sessions, pricer, from, to);
  const byDevice = totalsBy(sessions, pricer, from, to, (s) => s.deviceId);
  const daily = useMemo(() => dailyByPurpose(sessions, pricer, from, to), [sessions, pricer, from, to]);
  const grid = useMemo(() => heatmap(sessions, from, to, now), [sessions, from, to, now]);
  const usedPurposes = purposes.filter((p) => daily.some((d) => d[p.id] !== undefined));
  const days = Math.max(1, (to - from) / DAY);

  // Tracked vs metered applies to whole cycles.
  const isCycle = range === "cycle" || range === "last";
  const cycle = range === "last" ? last : cur;
  const metered = isCycle ? meteredForCycle(readings, cycle.start, cycle.end) : null;
  const trackedForMeter = metered ? trackedKwh(sessions, metered.fromMs, metered.toMs, now) : null;
  const untracked = metered && trackedForMeter !== null ? Math.max(0, metered.kwh - trackedForMeter) : null;

  if (sessionsQ.isLoading) return <div className="space-y-5 pt-2"><Skeleton className="h-24" /><Skeleton className="h-72" /></div>;

  const tipList = tips({
    byDevice, devices, totalCost: totals.cost, projectedKwh: summary.projectedKwh, nextCliff: summary.nextCliff,
    untrackedKwh: untracked, meteredKwh: metered?.kwh ?? null,
  });
  const maxCell = Math.max(0.0001, ...grid.flat());

  return (
    <div className="space-y-5 pt-2">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Insights</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Date range" value={range} onChange={setRange} options={[
            { value: "cycle" as const, label: "This cycle" }, { value: "last" as const, label: "Last cycle" },
            { value: "7" as const, label: "7 days" }, { value: "30" as const, label: "30 days" }, { value: "custom" as const, label: "Custom" },
          ]} />
          {range === "custom" && (
            <>
              <Input aria-label="From" type="date" value={cFrom} max={cTo} onChange={(e) => setCFrom(e.target.value)} className="!w-40" />
              <Input aria-label="To" type="date" value={cTo} min={cFrom} onChange={(e) => setCTo(e.target.value)} className="!w-40" />
            </>
          )}
        </div>
      </header>

      <div className="grid gap-5 md:grid-cols-3">
        <Stat label="Cost" value={formatRs(totals.cost)} tone="text-amber" sub={`${formatRs(totals.cost.div(days))} a day`} />
        <Stat label="Energy" value={formatKwh(totals.kwh)} tone="text-cyan" sub={`${formatUnits(totals.kwh / days)} a day`} />
        <CycleCompare sessions={sessions} pricer={pricer} cur={cur} last={last} now={now} />
      </div>

      {tipList.length > 0 && (
        <GlassCard title="Tips">
          <ul className="space-y-2 text-sm">
            {tipList.map((t) => <li key={t} className="flex gap-2"><Lightbulb size={16} className="mt-0.5 shrink-0 text-amber" aria-hidden />{t}</li>)}
          </ul>
        </GlassCard>
      )}

      <GlassCard title="Daily cost by purpose" action={<Badge kind="estimated" />}>
        {totals.kwh === 0 ? <p className="py-10 text-center text-sm text-muted">Nothing tracked in this range.</p> : (
          <>
            <div className="h-64" role="img" aria-label="Stacked daily cost by purpose">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={daily} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                  <CartesianGrid stroke="var(--line)" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5)} tick={{ fill: "var(--muted)", fontSize: 11 }} stroke="var(--line)" minTickGap={16} />
                  <YAxis tickFormatter={(v: number) => `Rs ${Math.round(v)}`} tick={{ fill: "var(--muted)", fontSize: 11 }} stroke="var(--line)" width={60} />
                  <Tooltip
                    formatter={(v, name) => [formatRs(Number(v)), purposes.find((p) => String(p.id) === String(name))?.name ?? String(name)]}
                    labelFormatter={(d) => dayLabel(String(d), now)}
                    contentStyle={{ background: "var(--base)", border: "1px solid var(--line)", borderRadius: 12, color: "var(--fg)" }} />
                  {usedPurposes.map((p) => (
                    <Area key={p.id} type="monotone" dataKey={String(p.id)} stackId="1" stroke={p.color} fill={p.color} fillOpacity={0.45} isAnimationActive={false} />
                  ))}
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {usedPurposes.map((p) => <li key={p.id} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />{p.name}</li>)}
            </ul>
          </>
        )}
      </GlassCard>

      <div className="grid gap-5 xl:grid-cols-2">
        <GlassCard title="Top devices by cost">
          {byDevice.length === 0 && untracked === null ? <p className="text-sm text-muted">Nothing tracked in this range.</p> : (
            <ul className="space-y-2.5">
              {byDevice.slice(0, 8).map((x) => {
                const d = devices.find((y) => y.id === x.key);
                const pct = totals.cost.gt(0) ? x.cost.div(totals.cost).mul(100).toNumber() : 0;
                return <Bar key={x.key} label={d?.name ?? "Deleted device"} pct={pct} value={`${formatRs(x.cost)} · ${formatKwh(x.kwh)}`} color="var(--color-cyan)" />;
              })}
              {untracked !== null && untracked > 0 && metered && (
                <Bar label="Untracked (meter − tracked)" pct={(untracked / metered.kwh) * 100} value={`${formatKwh(untracked)}`} color="var(--faint)" />
              )}
            </ul>
          )}
        </GlassCard>

        <GlassCard title="When you use electricity" action={<span className="text-xs text-muted">kWh by hour</span>}>
          <div className="overflow-x-auto">
            <table className="tnum w-full border-separate border-spacing-[2px] text-[10px]" aria-label="Energy by weekday and hour">
              <thead>
                <tr><th />{Array.from({ length: 24 }, (_, h) => <th key={h} className="font-normal text-faint">{h % 3 === 0 ? h : ""}</th>)}</tr>
              </thead>
              <tbody>
                {[1, 2, 3, 4, 5, 6, 0].map((wd) => (
                  <tr key={wd}>
                    <th className="pr-1 text-left font-normal text-muted">{WEEKDAY_LABELS[wd]}</th>
                    {grid[wd].map((v, h) => (
                      <td key={h} title={`${WEEKDAY_LABELS[wd]} ${String(h).padStart(2, "0")}:00 · ${formatKwh(v)}`}
                        className="h-5 min-w-3 rounded-[3px]" style={{ background: v > 0 ? `rgba(34, 211, 238, ${0.12 + 0.88 * (v / maxCell)})` : "var(--glass)" }} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-faint">Darker = more energy. Hover a cell for the figure. Evenings (18:30–22:30) are peak hours on Time-of-Use.</p>
        </GlassCard>
      </div>

      <MeterCard metered={metered} tracked={trackedForMeter} untracked={untracked} isCycle={isCycle} readings={readings} />
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone: string }) {
  return (
    <GlassCard>
      <div className="text-xs text-muted uppercase">{label}</div>
      <div className={`tnum mt-1 text-3xl font-semibold ${tone}`}>{value}</div>
      <div className="tnum mt-1 text-sm text-muted">{sub}</div>
    </GlassCard>
  );
}

function Bar({ label, pct, value, color }: { label: string; pct: number; value: string; color: string }) {
  return (
    <li>
      <div className="tnum mb-1 flex justify-between gap-2 text-sm"><span className="truncate">{label}</span><span className="shrink-0 text-muted">{value} · {Math.round(pct)}%</span></div>
      <div className="h-2 rounded-full bg-surface-strong"><div className="h-2 rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: color }} /></div>
    </li>
  );
}

/** This cycle so far vs. the same number of days of the last cycle. */
function CycleCompare({ sessions, pricer, cur, last, now }: {
  sessions: ReturnType<typeof useSessions>["data"] & object; pricer: ReturnType<typeof usePricing>["pricer"];
  cur: { start: number; end: number }; last: { start: number; end: number }; now: number;
}) {
  const elapsed = Math.min(now, cur.end) - cur.start;
  const a = costIn(sessions, pricer, cur.start, cur.start + elapsed);
  const b = costIn(sessions, pricer, last.start, Math.min(last.end, last.start + elapsed));
  const change = b.kwh > 0 ? ((a.kwh - b.kwh) / b.kwh) * 100 : null;
  return (
    <GlassCard>
      <div className="text-xs text-muted uppercase">This cycle vs. last</div>
      <div className="tnum mt-1 text-3xl font-semibold">
        {change === null ? "—" : <span className={change > 0 ? "text-rose" : "text-emerald"}>{change > 0 ? "▲" : "▼"} {Math.abs(Math.round(change))}%</span>}
      </div>
      <div className="tnum mt-1 text-sm text-muted">
        {formatKwh(a.kwh)} vs. {formatKwh(b.kwh)} over the same {Math.max(1, Math.round(elapsed / DAY))} days
      </div>
    </GlassCard>
  );
}

function MeterCard({ metered, tracked, untracked, isCycle, readings }: {
  metered: ReturnType<typeof meteredForCycle>; tracked: number | null; untracked: number | null; isCycle: boolean;
  readings: { id: number; readAt: number; readingKwh: number; note: string | null }[];
}) {
  const act = useAction();
  const nowMs = Date.now();
  const [date, setDate] = useState(dateOf(nowMs));
  const [time, setTime] = useState(timeOf(nowMs - (nowMs % 300_000)));
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");

  const add = async () => {
    const v = Number(value);
    const at = msOf(date, time);
    if (!(v > 0)) return toast.error("Enter the number on your meter, in kWh (units).");
    if (at > Date.now() + 60_000) return toast.error("A reading can't be in the future.");
    const prev = [...readings].filter((r) => r.readAt < at).at(-1);
    if (prev && v < prev.readingKwh) return toast.error(`That's lower than the reading before it (${prev.readingKwh} kWh). Meters only count up.`);
    await act((r) => r.addMeterReading({ readAt: at, readingKwh: v, note: note.trim() || null }), "Meter reading saved");
    setValue(""); setNote("");
  };

  return (
    <GlassCard title="Tracked vs. metered" action={<Badge kind="measured" />}>
      <div className="grid gap-5 xl:grid-cols-2">
        <div>
          {!isCycle ? (
            <p className="text-sm text-muted">Pick "This cycle" or "Last cycle" to compare with your meter.</p>
          ) : metered && tracked !== null && untracked !== null ? (
            <>
              <dl className="tnum grid grid-cols-3 gap-3 text-sm">
                <div><dt className="text-xs text-muted">Meter</dt><dd className="text-xl font-semibold">{formatUnits(metered.kwh)}</dd></div>
                <div><dt className="text-xs text-muted">Tracked</dt><dd className="text-xl font-semibold text-cyan">{formatUnits(tracked)}</dd></div>
                <div><dt className="text-xs text-muted">Untracked</dt><dd className="text-xl font-semibold text-faint">{formatUnits(untracked)}</dd></div>
              </dl>
              <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-surface-strong" aria-hidden>
                <div className="bg-cyan" style={{ width: `${Math.min(100, (tracked / Math.max(metered.kwh, tracked)) * 100)}%` }} />
              </div>
              <p className="mt-2 text-xs text-muted">
                Between {dayLabel(dateOf(metered.fromMs))} and {dayLabel(dateOf(metered.toMs))}.
                {!metered.fullCycle && " Add a reading from before the cycle started to cover the whole cycle."}
                {tracked > metered.kwh && " Tracked is higher than the meter, so some rated watts are probably too high."}
              </p>
              {metered.fullCycle && <p className="mt-1 text-xs text-muted">The projected bill uses your meter for this cycle.</p>}
            </>
          ) : (
            <p className="text-sm text-muted">Add two meter readings (one at or before the cycle start, one recent) to see how much your tracked devices explain. The difference is everything you don't track.</p>
          )}
        </div>
        <div>
          <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
            <Field label="Time">{(id) => <Input id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
            <Field label="Meter reading (kWh)">{(id) => <Input id={id} type="number" min={0} step="any" value={value} onChange={(e) => setValue(e.target.value)} />}</Field>
            <Field label="Note">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="optional" />}</Field>
            <Button type="submit" className="col-span-2"><Plus size={15} aria-hidden /> Add reading</Button>
          </form>
          {readings.length > 0 && (
            <ul className="tnum mt-3 max-h-40 divide-y divide-line overflow-y-auto text-sm">
              {[...readings].reverse().map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-1.5">
                  <span className="flex-1">{dayLabel(dateOf(r.readAt))} {timeOf(r.readAt)}{r.note && <span className="text-muted"> · {r.note}</span>}</span>
                  <span>{D(r.readingKwh).toDecimalPlaces(1).toString()} kWh</span>
                  <button aria-label="Delete reading" onClick={() => act((x) => x.deleteMeterReading(r.id), "Reading deleted")} className="rounded p-1 text-muted hover:text-rose"><Trash size={13} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </GlassCard>
  );
}
