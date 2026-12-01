/**
 * Manual entry (device, date, start, duration or end, purpose, note) and the what-if
 * calculator, which prices the same inputs without saving them.
 */
import { useState } from "react";
import { useAction, useDevices, usePurposes } from "@/app/data";
import { dateOf, msOf, timeOf } from "@/app/format";
import { Dialog } from "@/components/Dialog";
import { Button, Field, Input, Select } from "@/components/Form";
import { Segmented } from "@/components/Segmented";
import { effectiveWatts } from "@/core/model";
import { CostPreview } from "./CostPreview";

interface Props {
  open: boolean;
  onClose(): void;
  deviceId?: number;
  /** "whatif" prices without saving and also allows custom watts. */
  mode?: "log" | "whatif";
}

export function LogUsageDialog({ open, onClose, deviceId, mode = "log" }: Props) {
  const devices = (useDevices().data ?? []).filter((d) => !d.archived);
  const purposes = (usePurposes().data ?? []).filter((p) => !p.archived);
  const act = useAction();

  const defaultStart = Date.now() - 3_600_000;
  const rounded = defaultStart - (defaultStart % 300_000);
  const [dev, setDev] = useState<string>(String(deviceId ?? devices[0]?.id ?? (mode === "whatif" ? "custom" : "")));
  const [customW, setCustomW] = useState("100");
  const [purposeId, setPurposeId] = useState<string>("");
  const [date, setDate] = useState(dateOf(rounded));
  const [start, setStart] = useState(timeOf(rounded));
  const [by, setBy] = useState<"duration" | "end">("duration");
  const [hours, setHours] = useState("1");
  const [mins, setMins] = useState("0");
  const [end, setEnd] = useState(timeOf(rounded + 3_600_000));
  const [note, setNote] = useState("");

  const device = devices.find((d) => String(d.id) === dev);
  const watts = device ? effectiveWatts(device) : dev === "custom" ? Number(customW) : 0;
  const startMs = msOf(date, start);
  let endMs = by === "duration" ? startMs + (Number(hours) * 60 + Number(mins)) * 60_000 : msOf(date, end);
  if (by === "end" && endMs <= startMs) endMs += 86_400_000; // ends after midnight
  const purpose = purposeId || String(device?.defaultPurposeId ?? purposes[0]?.id ?? "");
  const inFuture = endMs > Date.now() + 60_000;
  const valid = device && endMs > startMs && !inFuture && purpose;

  const save = async () => {
    if (!device) return;
    await act((r) => r.createSession({
      deviceId: device.id, purposeId: Number(purpose), startedAt: startMs, endedAt: endMs, avgW: watts,
      energyWh: (watts * (endMs - startMs)) / 3_600_000, source: "manual", measured: false, note: note.trim() || null,
      scheduleId: null, scheduleDate: null,
    }), `Logged ${device.name}`);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={mode === "whatif" ? "What-if calculator" : "Log usage"}
      footer={<>
        <Button onClick={onClose}>{mode === "whatif" ? "Close" : "Cancel"}</Button>
        {mode === "log" && <Button variant="primary" disabled={!valid} onClick={save}>Save session</Button>}
      </>}>
      <div className="grid grid-cols-2 gap-4">
        {mode === "whatif" && <p className="col-span-2 text-sm text-muted">Price some usage without saving it.</p>}
        <Field label="Device" className={dev === "custom" ? "" : "col-span-2"}>
          {(id) => (
            <Select id={id} value={dev} onChange={(e) => { setDev(e.target.value); setPurposeId(""); }}>
              {!devices.length && mode === "log" && <option value="">Add a device first</option>}
              {devices.map((d) => <option key={d.id} value={d.id}>{d.name} · {Math.round(effectiveWatts(d))} W</option>)}
              {mode === "whatif" && <option value="custom">Custom watts…</option>}
            </Select>
          )}
        </Field>
        {dev === "custom" && (
          <Field label="Watts">{(id) => <Input id={id} type="number" min={1} value={customW} onChange={(e) => setCustomW(e.target.value)} />}</Field>
        )}
        <Field label="Date">{(id) => <Input id={id} type="date" value={date} max={dateOf(Date.now())} onChange={(e) => setDate(e.target.value)} />}</Field>
        <Field label="Start time">{(id) => <Input id={id} type="time" value={start} onChange={(e) => setStart(e.target.value)} />}</Field>
        <div className="col-span-2">
          <Segmented label="Length" value={by} onChange={setBy} options={[{ value: "duration" as const, label: "Duration" }, { value: "end" as const, label: "End time" }]} />
        </div>
        {by === "duration" ? (
          <>
            <Field label="Hours">{(id) => <Input id={id} type="number" min={0} value={hours} onChange={(e) => setHours(e.target.value)} />}</Field>
            <Field label="Minutes">{(id) => <Input id={id} type="number" min={0} max={59} value={mins} onChange={(e) => setMins(e.target.value)} />}</Field>
          </>
        ) : (
          <Field label="End time" help="Earlier than the start means the next day." className="col-span-2">
            {(id) => <Input id={id} type="time" value={end} onChange={(e) => setEnd(e.target.value)} />}
          </Field>
        )}
        {mode === "log" && (
          <>
            <Field label="Purpose">
              {(id) => (
                <Select id={id} value={purpose} onChange={(e) => setPurposeId(e.target.value)}>
                  {purposes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              )}
            </Field>
            <Field label="Note (optional)">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          </>
        )}
        {mode === "log" && inFuture && <p className="col-span-2 text-sm text-rose">The session can't end in the future. Use a timer for usage that is still going.</p>}
        <div className="col-span-2"><CostPreview watts={watts} startMs={startMs} endMs={endMs} /></div>
      </div>
    </Dialog>
  );
}
