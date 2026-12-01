/**
 * Devices: glass cards with today's kWh and rupees and a Start/Stop timer; the schedule list;
 * add from the preset library, edit and archive.
 */
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { AlertTriangle, Archive, Calculator, CalendarClock, Pencil, Play, Plus, Square, Timer, Trash } from "lucide-react";
import { useState } from "react";
import { startTimerOn, stopTimer, useAction, useDevices, useNow, usePricing, usePurposes, useSchedules, useSessions } from "@/app/data";
import { clock, wattsLabel } from "@/app/format";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { Button, Skeleton } from "@/components/Form";
import { GlassCard } from "@/components/GlassCard";
import { iconFor } from "@/components/icons";
import { Toggle } from "@/components/Toggle";
import { breakdown, dayBounds, sessionWh } from "@/core/energy/projections";
import { describeSchedule } from "@/core/energy/schedules";
import { effectiveWatts, type Device, type Schedule, type Session } from "@/core/model";
import { formatKwh, formatRs } from "@/core/tariff/money";
import { DeviceDialog } from "./DeviceDialog";
import { LogUsageDialog } from "./LogUsageDialog";
import { ScheduleDialog } from "./ScheduleDialog";


type DialogState =
  | { kind: "add" } | { kind: "edit"; device: Device } | { kind: "log"; deviceId?: number } | { kind: "whatif" }
  | { kind: "schedule"; deviceId?: number; schedule?: Schedule } | null;

export function DevicesScreen() {
  const { t } = useTranslation();
  const devicesQ = useDevices();
  const sessions = useSessions().data;
  const schedules = useSchedules().data ?? [];
  const purposes = usePurposes().data ?? [];
  const now = useNow(1000);
  const { pricer } = usePricing(sessions, now);
  const act = useAction();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [showArchived, setShowArchived] = useState(false);

  const devices = (devicesQ.data ?? []).filter((d) => showArchived || !d.archived);
  const today = dayBounds(now);
  const byDevice = breakdown(sessions ?? [], pricer, today.start, today.end, (s) => s.deviceId);
  const running = new Map((sessions ?? []).filter((s) => s.endedAt === null).map((s) => [s.deviceId, s]));
  const archivedCount = (devicesQ.data ?? []).filter((d) => d.archived).length;

  return (
    <div className="space-y-5 pt-2">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("devices.title")}</h1>
          <p className="mt-1 text-sm text-muted">{t("devices.subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setDialog({ kind: "whatif" })}><Calculator size={16} aria-hidden /> {t("common.whatIf")}</Button>
          <Button onClick={() => setDialog({ kind: "log" })} disabled={!devices.length}><Timer size={16} aria-hidden /> {t("common.logUsage")}</Button>
          <Button variant="primary" onClick={() => setDialog({ kind: "add" })}><Plus size={16} aria-hidden /> {t("devices.add")}</Button>
        </div>
      </header>

      {devicesQ.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-48" />)}</div>
      ) : devices.length === 0 ? (
        <EmptyState icon={Plus} title="No devices yet" body="Add your appliances from the preset library. You can change the watts to match the label on each one." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {devices.map((d) => (
            <DeviceCard key={d.id} device={d} now={now} running={running.get(d.id)} today={byDevice.get(d.id)}
              purposeName={purposes.find((p) => p.id === d.defaultPurposeId)?.name}
              onStart={() => act(startTimerOn(d), `${d.name} timer started`)}
              onStop={(s) => act(stopTimer(s), `${d.name} stopped · ${formatKwh(sessionWh(s, Date.now()) / 1000)}`)}
              onEdit={() => setDialog({ kind: "edit", device: d })}
              onLog={() => setDialog({ kind: "log", deviceId: d.id })}
              onSchedule={() => setDialog({ kind: "schedule", deviceId: d.id })}
              onArchive={() => act((r) => r.updateDevice(d.id, { archived: !d.archived }), d.archived ? `${d.name} restored` : `${d.name} archived. Its history is kept.`)}
            />
          ))}
        </div>
      )}
      {archivedCount > 0 && (
        <button className="text-sm text-muted underline-offset-2 hover:text-fg hover:underline" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? "Hide archived devices" : `Show ${archivedCount} archived device${archivedCount > 1 ? "s" : ""}`}
        </button>
      )}

      <GlassCard title={t("devices.schedules")} action={<Button onClick={() => setDialog({ kind: "schedule" })} disabled={!devices.length}><CalendarClock size={16} aria-hidden /> {t("devices.newSchedule")}</Button>}>
        {schedules.length === 0 ? (
          <p className="text-sm text-muted">Recurring usage such as a fridge 24/7, a fan 22:00–06:00 or a pump 30 minutes a day. Sessions are created automatically.</p>
        ) : (
          <ul className="divide-y divide-line">
            {schedules.map((s) => {
              const d = (devicesQ.data ?? []).find((x) => x.id === s.deviceId);
              const Icon = iconFor(d?.icon ?? "zap");
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                  <Icon size={18} className="text-cyan" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{d?.name ?? "Deleted device"}</div>
                    <div className="tnum text-xs text-muted">{describeSchedule(s)} · {purposes.find((p) => p.id === s.purposeId)?.name}</div>
                  </div>
                  <div className="w-36"><Toggle id={`sched-${s.id}`} checked={s.active} label={s.active ? "Active" : "Paused"}
                    onChange={(v) => act((r) => r.updateSchedule(s.id, { active: v }))} /></div>
                  <Button aria-label="Edit schedule" onClick={() => setDialog({ kind: "schedule", schedule: s })}><Pencil size={15} /></Button>
                  <Button aria-label="Delete schedule" variant="danger" onClick={() => act((r) => r.deleteSchedule(s.id), "Schedule deleted. Sessions it already created are kept.")}><Trash size={15} /></Button>
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      {dialog?.kind === "add" && <DeviceDialog open onClose={() => setDialog(null)} />}
      {dialog?.kind === "edit" && <DeviceDialog open device={dialog.device} onClose={() => setDialog(null)} />}
      {dialog?.kind === "log" && <LogUsageDialog open deviceId={dialog.deviceId} onClose={() => setDialog(null)} />}
      {dialog?.kind === "whatif" && <LogUsageDialog open mode="whatif" onClose={() => setDialog(null)} />}
      {dialog?.kind === "schedule" && <ScheduleDialog open deviceId={dialog.deviceId} schedule={dialog.schedule} onClose={() => setDialog(null)} />}
    </div>
  );
}

function DeviceCard(props: {
  device: Device; now: number; running?: Session; today?: { kwh: number; cost: import("decimal.js").default }; purposeName?: string;
  onStart(): void; onStop(s: Session): void; onEdit(): void; onLog(): void; onSchedule(): void; onArchive(): void;
}) {
  const { t } = useTranslation();
  const { device: d, now, running, today } = props;
  const Icon = iconFor(d.icon);
  const elapsed = running ? now - running.startedAt : 0;
  const overdue = running && elapsed > d.maxSessionHours * 3_600_000;

  return (
    <GlassCard className={`flex flex-col gap-4 ${d.archived ? "opacity-60" : ""} ${running ? "ring-1 ring-cyan/50" : ""}`}>
      <div className="flex items-start gap-3">
        <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl border ${running ? "border-cyan/60 bg-cyan/15 text-cyan" : "border-line bg-surface-strong text-muted"}`}>
          <Icon size={20} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{d.name}</h3>
          <p className="tnum truncate text-xs text-muted">
            {wattsLabel(effectiveWatts(d))}{d.dutyCycle < 1 && ` (${wattsLabel(d.ratedW)} × ${Math.round(d.dutyCycle * 100)}%)`}
            {d.room && ` · ${d.room}`}{props.purposeName && ` · ${props.purposeName}`}
          </p>
        </div>
        {d.source === "this_pc" ? <span className="text-xs text-muted">Live</span> : <Badge kind="estimated" />}
      </div>

      <div className="tnum grid grid-cols-2 gap-2 text-sm">
        <div><div className="text-xs text-muted">{t("devices.today")}</div><div className="font-medium">{formatKwh(today?.kwh ?? 0)}</div></div>
        <div><div className="text-xs text-muted">{t("devices.costToday")}</div><div className="font-medium text-amber">{formatRs(today?.cost ?? 0)}</div></div>
      </div>

      {running && (
        <div className={`tnum flex items-center justify-between rounded-xl px-3 py-2 text-sm ${overdue ? "border border-rose/40 bg-rose/10" : "bg-cyan/10"}`}>
          <span className="flex items-center gap-2">
            {overdue && <AlertTriangle size={14} className="text-rose" aria-hidden />}
            {overdue ? t("devices.forgot") : t("devices.running")}
          </span>
          <span className="font-semibold">{clock(elapsed)}</span>
        </div>
      )}

      <div className="mt-auto flex items-center gap-2">
        {!d.archived && d.source === "this_pc" && (
          <span className="flex-1 rounded-xl border border-cyan/30 bg-cyan/10 px-3 py-2 text-center text-xs text-cyan">{t("devices.auto")}</span>
        )}
        {!d.archived && d.source !== "this_pc" && (running ? (
          <motion.button whileTap={{ scale: 0.96 }} onClick={() => props.onStop(running)}
            className="relative inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-cyan/90 px-3 py-2 text-sm font-semibold text-[#04121a] shadow-[0_0_24px_rgba(34,211,238,0.55)]">
            <motion.span aria-hidden className="absolute inset-0 rounded-xl ring-2 ring-cyan" animate={{ opacity: [0.9, 0.2, 0.9] }} transition={{ duration: 2, repeat: Infinity }} />
            <Square size={14} aria-hidden /> {t("common.stop")}
          </motion.button>
        ) : (
          <Button variant="primary" className="flex-1" onClick={props.onStart}><Play size={14} aria-hidden /> {t("common.start")}</Button>
        ))}
        {!d.archived && d.source !== "this_pc" && <Button aria-label={`Log usage for ${d.name}`} title="Log usage" onClick={props.onLog}><Timer size={15} /></Button>}
        {!d.archived && d.source !== "this_pc" && <Button aria-label={`Schedule ${d.name}`} title="Schedule" onClick={props.onSchedule}><CalendarClock size={15} /></Button>}
        <Button aria-label={`Edit ${d.name}`} title="Edit" onClick={props.onEdit}><Pencil size={15} /></Button>
        <Button aria-label={d.archived ? `Restore ${d.name}` : `Archive ${d.name}`} title={d.archived ? "Restore" : "Archive"} onClick={props.onArchive}><Archive size={15} /></Button>
      </div>
    </GlassCard>
  );
}
