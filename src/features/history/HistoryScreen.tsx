/**
 * History: sessions on a timeline grouped by day, with filters (device, purpose, dates),
 * edit, delete and bulk re-tagging.
 */
import { History as HistoryIcon, Plus, Tag, Trash } from "lucide-react";
import { useMemo, useState } from "react";
import { useAction, useDevices, useNow, usePricing, usePurposes, useSessions } from "@/app/data";
import { dateOf, dayLabel, durationLabel, msOf, timeOf, wattsLabel } from "@/app/format";
import { Badge } from "@/components/Badge";
import { Dialog } from "@/components/Dialog";
import { EmptyState } from "@/components/EmptyState";
import { Button, Field, Input, Select, Skeleton } from "@/components/Form";
import { GlassCard } from "@/components/GlassCard";
import { iconFor } from "@/components/icons";
import type { Session } from "@/core/model";
import { D, formatKwh, formatRs } from "@/core/tariff/money";
import { LogUsageDialog } from "@/features/devices/LogUsageDialog";
import { SessionDialog } from "./SessionDialog";

const SOURCE_LABEL: Record<Session["source"], string> = {
  timer: "Timer", manual: "Manual", schedule: "Schedule", pc_monitor: "This PC", plug: "Smart plug",
};

export function HistoryScreen() {
  const now = useNow(5000);
  const sessionsQ = useSessions();
  const devices = useDevices().data ?? [];
  const purposes = usePurposes().data ?? [];
  const { pricer } = usePricing(sessionsQ.data, now);
  const act = useAction();

  const [deviceId, setDeviceId] = useState("");
  const [purposeId, setPurposeId] = useState("");
  const [from, setFrom] = useState(dateOf(now - 13 * 86_400_000));
  const [to, setTo] = useState(dateOf(now));
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [retagTo, setRetagTo] = useState("");
  const [editing, setEditing] = useState<Session | null>(null);
  const [logging, setLogging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fromMs = msOf(from, "00:00");
  const toMs = msOf(to, "00:00") + 86_400_000;

  const filtered = useMemo(() => (sessionsQ.data ?? []).filter((s) =>
    s.startedAt < toMs && (s.endedAt ?? Infinity) > fromMs &&
    (!deviceId || s.deviceId === Number(deviceId)) && (!purposeId || s.purposeId === Number(purposeId)),
  ), [sessionsQ.data, fromMs, toMs, deviceId, purposeId]);

  const groups = useMemo(() => {
    const m = new Map<string, Session[]>();
    for (const s of filtered) {
      const k = dateOf(s.startedAt);
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [filtered]);

  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleDay = (list: Session[]) => setSelected((s) => {
    const n = new Set(s);
    const all = list.every((x) => n.has(x.id));
    for (const x of list) if (all) n.delete(x.id); else n.add(x.id);
    return n;
  });
  const sel = [...selected].filter((id) => filtered.some((s) => s.id === id));

  return (
    <div className="space-y-5 pt-2">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">History</h1>
        <Button variant="primary" onClick={() => setLogging(true)} disabled={!devices.length}><Plus size={16} aria-hidden /> Log usage</Button>
      </header>

      <GlassCard>
        <div className="grid gap-3 md:grid-cols-4">
          <Field label="Device">
            {(id) => <Select id={id} value={deviceId} onChange={(e) => setDeviceId(e.target.value)}><option value="">All devices</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}
          </Field>
          <Field label="Purpose">
            {(id) => <Select id={id} value={purposeId} onChange={(e) => setPurposeId(e.target.value)}><option value="">All purposes</option>{purposes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}
          </Field>
          <Field label="From">{(id) => <Input id={id} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="To">{(id) => <Input id={id} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
      </GlassCard>

      {sel.length > 0 && (
        <div className="glass sticky top-0 z-10 flex flex-wrap items-center gap-3 !rounded-2xl px-4 py-3">
          <span className="text-sm font-medium">{sel.length} selected</span>
          <Select aria-label="Re-tag to purpose" value={retagTo} onChange={(e) => setRetagTo(e.target.value)} className="!w-48">
            <option value="">Re-tag as…</option>
            {purposes.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Button disabled={!retagTo} onClick={async () => {
            await act((r) => r.retagSessions(sel, Number(retagTo)), `Re-tagged ${sel.length} session${sel.length > 1 ? "s" : ""}`);
            setSelected(new Set()); setRetagTo("");
          }}><Tag size={15} aria-hidden /> Apply</Button>
          <Button variant="danger" onClick={() => setConfirmDelete(true)}><Trash size={15} aria-hidden /> Delete</Button>
          <Button className="ml-auto" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      {sessionsQ.isLoading ? (
        <Skeleton className="h-64" />
      ) : groups.length === 0 ? (
        <EmptyState icon={HistoryIcon} title="No sessions in this range" body="Start a timer, use quick add on the Dashboard, log usage by hand or set up a schedule." />
      ) : (
        groups.map(([date, list]) => {
          const tot = list.reduce((a, s) => { const p = pricer.price(s); return { kwh: a.kwh + p.kwh, cost: a.cost.plus(p.avgCost) }; }, { kwh: 0, cost: D(0) });
          const allSel = list.every((s) => selected.has(s.id));
          return (
            <GlassCard key={date} className="!p-0">
              <div className="flex items-center gap-3 border-b border-line px-5 py-3">
                <input type="checkbox" aria-label={`Select all on ${dayLabel(date, now)}`} checked={allSel} onChange={() => toggleDay(list)} className="h-4 w-4 accent-cyan-400" />
                <h2 className="flex-1 font-semibold">{dayLabel(date, now)}</h2>
                <span className="tnum text-sm text-muted">{formatKwh(tot.kwh)}</span>
                <span className="tnum w-28 text-right text-sm font-semibold text-amber">{formatRs(tot.cost)}</span>
              </div>
              <ul className="divide-y divide-line">
                {list.map((s) => {
                  const d = devices.find((x) => x.id === s.deviceId);
                  const p = purposes.find((x) => x.id === s.purposeId);
                  const Icon = iconFor(d?.icon ?? "zap");
                  const price = pricer.price(s);
                  const end = s.endedAt ?? now;
                  const ongoing = end > now;
                  return (
                    <li key={s.id} className="flex items-center gap-3 px-5 py-2.5 hover:bg-surface">
                      <input type="checkbox" aria-label={`Select ${d?.name} at ${timeOf(s.startedAt)}`} checked={selected.has(s.id)} onChange={() => toggle(s.id)} className="h-4 w-4 accent-cyan-400" />
                      <button onClick={() => setEditing(s)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                        <span className="tnum w-28 shrink-0 text-sm text-muted">{timeOf(s.startedAt)}–{s.endedAt === null ? "now" : timeOf(s.endedAt)}{s.endedAt !== null && dateOf(s.endedAt - 1) !== dateOf(s.startedAt) && <sup className="ml-0.5 text-[10px]">+1d</sup>}</span>
                        <Icon size={17} className="shrink-0 text-cyan" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{d?.name ?? "Unknown device"}{s.note && <span className="font-normal text-muted"> · {s.note}</span>}</span>
                          <span className="tnum block text-xs text-muted">
                            {durationLabel(Math.min(end, now) - s.startedAt)}{ongoing && " so far"} · {wattsLabel(s.avgW)} · {SOURCE_LABEL[s.source]}
                          </span>
                        </span>
                        <span className="hidden items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs md:inline-flex">
                          <span className="h-2 w-2 rounded-full" style={{ background: p?.color }} aria-hidden />{p?.name}
                        </span>
                        <Badge kind={s.measured ? "measured" : "estimated"} />
                        <span className="tnum w-24 text-right text-sm">{formatKwh(price.kwh)}</span>
                        <span className="tnum w-24 text-right text-sm font-medium text-amber">{formatRs(price.avgCost)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </GlassCard>
          );
        })
      )}
      <p className="text-xs text-faint">Costs use the average-rate method, so they add up to the projected bill. Open a session to see its marginal cost.</p>

      {editing && <SessionDialog session={editing} onClose={() => setEditing(null)} />}
      {logging && <LogUsageDialog open onClose={() => setLogging(false)} />}
      {confirmDelete && (
        <Dialog open title="Delete sessions?" onClose={() => setConfirmDelete(false)}
          footer={<>
            <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="danger" onClick={async () => {
              await act((r) => r.deleteSessions(sel), `Deleted ${sel.length} session${sel.length > 1 ? "s" : ""}`);
              setSelected(new Set()); setConfirmDelete(false);
            }}>Delete {sel.length}</Button>
          </>}>
          <p className="text-sm">This permanently deletes {sel.length} session{sel.length > 1 ? "s" : ""} and can't be undone. Days created by a schedule will be skipped, not regenerated.</p>
        </Dialog>
      )}
    </div>
  );
}
