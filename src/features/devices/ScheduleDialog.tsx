/**
 * Create or edit a recurring schedule: daily or on chosen weekdays, a start time and a
 * duration (or all day). Sessions are generated automatically as each occurrence starts.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { runSchedulesNow, useAction, useDevices, usePurposes } from "@/app/data";
import { dateOf } from "@/app/format";
import { Dialog } from "@/components/Dialog";
import { Button, Field, Input, Select } from "@/components/Form";
import { Segmented } from "@/components/Segmented";
import { Toggle } from "@/components/Toggle";
import { formatRrule, parseRrule, WEEKDAY_LABELS } from "@/core/energy/schedules";
import { effectiveWatts, type NewSchedule, type Schedule } from "@/core/model";
import { formatKwh } from "@/core/tariff/money";

interface Props {
  open: boolean;
  onClose(): void;
  deviceId?: number;
  schedule?: Schedule;
}

export function ScheduleDialog({ open, onClose, deviceId, schedule }: Props) {
  const devices = (useDevices().data ?? []).filter((d) => !d.archived);
  const purposes = (usePurposes().data ?? []).filter((p) => !p.archived);
  const act = useAction();
  const qc = useQueryClient();

  const r0 = schedule ? parseRrule(schedule.rrule) : { freq: "DAILY" as const };
  const [dev, setDev] = useState(String(schedule?.deviceId ?? deviceId ?? devices[0]?.id ?? ""));
  const device = devices.find((d) => String(d.id) === dev);
  const [purposeId, setPurposeId] = useState(String(schedule?.purposeId ?? ""));
  const [freq, setFreq] = useState<"DAILY" | "WEEKLY">(r0.freq);
  const [days, setDays] = useState<number[]>(r0.freq === "WEEKLY" ? r0.days : [1, 2, 3, 4, 5]);
  const [allDay, setAllDay] = useState(schedule ? schedule.durationMin >= 1440 && schedule.startTime === "00:00" : false);
  const [start, setStart] = useState(schedule?.startTime ?? "22:00");
  const [hours, setHours] = useState(String(schedule ? Math.floor(schedule.durationMin / 60) : 8));
  const [mins, setMins] = useState(String(schedule ? schedule.durationMin % 60 : 0));
  const [active, setActive] = useState(schedule?.active ?? true);

  const purpose = purposeId || String(device?.defaultPurposeId ?? "");
  const durationMin = allDay ? 1440 : Number(hours) * 60 + Number(mins);
  const valid = device && purpose && durationMin > 0 && durationMin <= 1440 && (freq === "DAILY" || days.length > 0);
  const perDayKwh = device ? (effectiveWatts(device) * durationMin) / 60 / 1000 : 0;

  const save = async () => {
    if (!device) return;
    const data: NewSchedule = {
      deviceId: device.id, purposeId: Number(purpose),
      rrule: formatRrule(freq === "DAILY" ? { freq } : { freq, days }),
      startTime: allDay ? "00:00" : start, durationMin, dutyCycle: null, active,
      startsOn: schedule?.startsOn ?? dateOf(Date.now()),
    };
    await act(async (r) => { if (schedule) await r.updateSchedule(schedule.id, data); else await r.createSchedule(data); }, schedule ? "Schedule updated" : "Schedule added");
    await runSchedulesNow(qc);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={schedule ? "Edit schedule" : "New schedule"}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!valid} onClick={save}>Save schedule</Button></>}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Device">
          {(id) => (
            <Select id={id} value={dev} onChange={(e) => { setDev(e.target.value); setPurposeId(""); }} disabled={!!schedule}>
              {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Purpose">
          {(id) => (
            <Select id={id} value={purpose} onChange={(e) => setPurposeId(e.target.value)}>
              {purposes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          )}
        </Field>
        <div className="col-span-2 flex flex-wrap items-center gap-3">
          <Segmented label="Repeat" value={freq} onChange={setFreq} options={[{ value: "DAILY" as const, label: "Every day" }, { value: "WEEKLY" as const, label: "Some days" }]} />
          {freq === "WEEKLY" && (
            <div role="group" aria-label="Days" className="flex gap-1">
              {WEEKDAY_LABELS.map((l, i) => (
                <button key={l} aria-pressed={days.includes(i)} onClick={() => setDays((d) => (d.includes(i) ? d.filter((x) => x !== i) : [...d, i].sort()))}
                  className={`rounded-lg px-2 py-1 text-xs ${days.includes(i) ? "bg-cyan/20 font-semibold text-cyan ring-1 ring-cyan" : "border border-line text-muted"}`}>
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="col-span-2">
          <Toggle id="allday" checked={allDay} onChange={setAllDay} label="All day (24/7)" help="For always-on devices such as a fridge or router." />
        </div>
        {!allDay && (
          <>
            <Field label="Starts at" className="col-span-2">{(id) => <Input id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
            <Field label="Hours">{(id) => <Input id={id} type="number" min={0} max={24} value={hours} onChange={(e) => setHours(e.target.value)} />}</Field>
            <Field label="Minutes">{(id) => <Input id={id} type="number" min={0} max={59} value={mins} onChange={(e) => setMins(e.target.value)} />}</Field>
          </>
        )}
        <div className="col-span-2"><Toggle id="active" checked={active} onChange={setActive} label="Active" /></div>
        {device && durationMin > 0 && (
          <p className="tnum col-span-2 rounded-xl border border-line bg-surface p-3 text-sm text-muted">
            About <strong className="text-fg">{formatKwh(perDayKwh)}</strong> per occurrence (estimated). Sessions appear as each occurrence starts;
            delete one in History to skip that day, or edit it to change that day only.
          </p>
        )}
      </div>
    </Dialog>
  );
}
