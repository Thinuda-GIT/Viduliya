/**
 * Edit one session: purpose, start, end, average watts and note; or delete it.
 * Deleting a schedule-generated session skips that day of the schedule.
 */
import { useState } from "react";
import { useAction, useDevices, usePurposes } from "@/app/data";
import { dateOf, msOf, timeOf } from "@/app/format";
import { Dialog } from "@/components/Dialog";
import { Button, Field, Input, Select } from "@/components/Form";
import type { Session } from "@/core/model";
import { CostPreview } from "@/features/devices/CostPreview";

export function SessionDialog({ session, onClose }: { session: Session; onClose(): void }) {
  const devices = useDevices().data ?? [];
  const purposes = (usePurposes().data ?? []).filter((p) => !p.archived || p.id === session.purposeId);
  const act = useAction();
  const device = devices.find((d) => d.id === session.deviceId);
  const running = session.endedAt === null;

  const [purposeId, setPurposeId] = useState(String(session.purposeId));
  const [sDate, setSDate] = useState(dateOf(session.startedAt));
  const [sTime, setSTime] = useState(timeOf(session.startedAt));
  const [eDate, setEDate] = useState(dateOf(session.endedAt ?? Date.now()));
  const [eTime, setETime] = useState(timeOf(session.endedAt ?? Date.now()));
  const [watts, setWatts] = useState(String(session.avgW));
  const [note, setNote] = useState(session.note ?? "");

  const startMs = msOf(sDate, sTime);
  const endMs = running ? Date.now() : msOf(eDate, eTime);
  const w = Number(watts);
  const valid = endMs > startMs && w > 0 && (running || endMs <= Date.now() + 60_000 || session.source === "schedule");

  const save = async () => {
    await act((r) => r.updateSession(session.id, {
      purposeId: Number(purposeId), startedAt: startMs, avgW: w, note: note.trim() || null,
      ...(running ? {} : { endedAt: endMs, energyWh: (w * (endMs - startMs)) / 3_600_000 }),
    }), "Session updated");
    onClose();
  };
  const remove = async () => {
    await act((r) => r.deleteSessions([session.id]), session.scheduleId !== null ? "Deleted. This day is skipped in the schedule." : "Session deleted");
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={`${device?.name ?? "Session"}${running ? " (running)" : ""}`}
      footer={<>
        <Button variant="danger" onClick={remove} className="mr-auto">Delete</Button>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!valid} onClick={save}>Save</Button>
      </>}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Purpose">
          {(id) => <Select id={id} value={purposeId} onChange={(e) => setPurposeId(e.target.value)}>{purposes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}
        </Field>
        <Field label="Average watts" help={session.measured ? "Measured value." : "Estimated from the device's rated watts."}>
          {(id) => <Input id={id} type="number" min={0.1} step="any" value={watts} onChange={(e) => setWatts(e.target.value)} />}
        </Field>
        <Field label="Start date">{(id) => <Input id={id} type="date" value={sDate} onChange={(e) => setSDate(e.target.value)} />}</Field>
        <Field label="Start time">{(id) => <Input id={id} type="time" value={sTime} onChange={(e) => setSTime(e.target.value)} />}</Field>
        {!running && (
          <>
            <Field label="End date">{(id) => <Input id={id} type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} />}</Field>
            <Field label="End time">{(id) => <Input id={id} type="time" value={eTime} onChange={(e) => setETime(e.target.value)} />}</Field>
          </>
        )}
        <Field label="Note" className="col-span-2">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        {session.scheduleId !== null && <p className="col-span-2 text-xs text-muted">From a schedule ({session.scheduleDate}). Changes apply to this day only.</p>}
        {endMs <= startMs && <p className="col-span-2 text-sm text-rose">The end must be after the start.</p>}
        <div className="col-span-2"><CostPreview watts={w} startMs={startMs} endMs={endMs} measured={session.measured} excludeId={session.id} /></div>
      </div>
    </Dialog>
  );
}
