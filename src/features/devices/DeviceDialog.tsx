/**
 * Add a device (from the preset library or custom) or edit one.
 */
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useAction, usePurposes } from "@/app/data";
import { wattsLabel } from "@/app/format";
import { Dialog } from "@/components/Dialog";
import { Button, Field, Input, Select } from "@/components/Form";
import { DEVICE_ICON_KEYS, iconFor } from "@/components/icons";
import { effectiveWatts, type Device, type NewDevice } from "@/core/model";
import { PRESETS, PRESET_NOTE, type Preset } from "@/core/presets";

interface Props {
  open: boolean;
  onClose(): void;
  /** Edit this device; omit to add a new one. */
  device?: Device;
}

interface FormState {
  name: string; icon: string; category: string; room: string; ratedW: string; dutyPct: string;
  purposeId: string; maxHours: string; standbyW: string; range: string;
}

const fromDevice = (d: Device): FormState => ({
  name: d.name, icon: d.icon, category: d.category, room: d.room ?? "", ratedW: String(d.ratedW),
  dutyPct: String(Math.round(d.dutyCycle * 100)), purposeId: String(d.defaultPurposeId ?? ""),
  maxHours: String(d.maxSessionHours), standbyW: String(d.standbyW), range: "",
});

export function DeviceDialog({ open, onClose, device }: Props) {
  const purposes = usePurposes().data ?? [];
  const act = useAction();
  const [step, setStep] = useState<"pick" | "form">(device ? "form" : "pick");
  const [q, setQ] = useState("");
  const [f, setF] = useState<FormState>(() =>
    device ? fromDevice(device) : { name: "", icon: "plug", category: "Other", room: "", ratedW: "", dutyPct: "100", purposeId: "", maxHours: "12", standbyW: "0", range: "" },
  );
  const set = (k: keyof FormState) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const presets = useMemo(() => PRESETS.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())), [q]);

  const choose = (p: Preset | null) => {
    if (p) {
      const purpose = purposes.find((x) => x.name === p.purpose);
      setF({
        name: p.name, icon: p.icon, category: p.category, room: "", ratedW: String(p.defaultW),
        dutyPct: String(Math.round(p.dutyCycle * 100)), purposeId: String(purpose?.id ?? ""),
        maxHours: String(p.maxSessionHours), standbyW: "0",
        range: p.minW === p.maxW ? `Typical: ${wattsLabel(p.minW)}` : `Typical: ${wattsLabel(p.minW)}–${wattsLabel(p.maxW)}`,
      });
    }
    setStep("form");
  };

  const rated = Number(f.ratedW);
  const duty = Number(f.dutyPct) / 100;
  const valid = f.name.trim() && rated > 0 && duty > 0 && duty <= 1 && Number(f.maxHours) > 0 && f.purposeId;

  const save = async () => {
    const data: NewDevice = {
      name: f.name.trim(), icon: f.icon, category: f.category.trim() || "Other", room: f.room.trim() || null,
      ratedW: rated, standbyW: Math.max(0, Number(f.standbyW) || 0), dutyCycle: duty, source: device?.source ?? "rated",
      defaultPurposeId: Number(f.purposeId), maxSessionHours: Number(f.maxHours),
    };
    const ok = await act(async (r) => { if (device) await r.updateDevice(device.id, data); else await r.createDevice(data); return true; }, device ? "Device updated" : `${data.name} added`);
    if (ok !== undefined || device) onClose();
  };

  const title = device ? `Edit ${device.name}` : step === "pick" ? "Add a device" : "Device details";

  return (
    <Dialog open={open} onClose={onClose} title={title} wide={step === "pick"}
      footer={step === "form" && (
        <>
          {!device && <Button onClick={() => setStep("pick")}>Back</Button>}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={save}>{device ? "Save" : "Add device"}</Button>
        </>
      )}>
      {step === "pick" ? (
        <div>
          <div className="relative mb-4">
            <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-faint" aria-hidden />
            <Input aria-label="Search presets" placeholder="Search appliances…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" autoFocus />
          </div>
          <p className="mb-3 text-xs text-muted">{PRESET_NOTE}</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {presets.map((p) => {
              const Icon = iconFor(p.icon);
              return (
                <button key={p.key} onClick={() => choose(p)}
                  className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left hover:border-cyan/60 hover:bg-surface-strong">
                  <Icon size={20} className="shrink-0 text-cyan" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="tnum block text-xs text-muted">
                      {p.minW === p.maxW ? wattsLabel(p.minW) : `${wattsLabel(p.minW)}–${wattsLabel(p.maxW)}`}
                      {p.dutyCycle < 1 && ` · ${Math.round(p.dutyCycle * 100)}% duty`}
                    </span>
                  </span>
                </button>
              );
            })}
            <button onClick={() => choose(null)} className="rounded-xl border border-dashed border-line p-3 text-left text-sm text-muted hover:border-cyan/60 hover:text-fg">
              + Custom device
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Name" className="col-span-2">{(id) => <Input id={id} value={f.name} onChange={set("name")} autoFocus />}</Field>
          <Field label="Rated watts" help={f.range ? `${f.range}. ${PRESET_NOTE}` : "From the label on your device."}>
            {(id) => <Input id={id} type="number" min={0.1} step="any" value={f.ratedW} onChange={set("ratedW")} />}
          </Field>
          <Field label="Duty cycle (%)" help="How much of the time it actually draws power. Fridges ≈ 40%, inverter ACs ≈ 60%.">
            {(id) => <Input id={id} type="number" min={1} max={100} value={f.dutyPct} onChange={set("dutyPct")} />}
          </Field>
          <Field label="Default purpose">
            {(id) => (
              <Select id={id} value={f.purposeId} onChange={set("purposeId")}>
                <option value="" disabled>Choose…</option>
                {purposes.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Room (optional)">{(id) => <Input id={id} value={f.room} onChange={set("room")} placeholder="e.g. Bedroom" />}</Field>
          <Field label="Category">{(id) => <Input id={id} value={f.category} onChange={set("category")} />}</Field>
          <Field label='"Forgot to stop?" after (hours)'>
            {(id) => <Input id={id} type="number" min={0.25} step="any" value={f.maxHours} onChange={set("maxHours")} />}
          </Field>
          <Field label="Standby watts" help="Shown for reference; standby is not tracked yet.">
            {(id) => <Input id={id} type="number" min={0} step="any" value={f.standbyW} onChange={set("standbyW")} />}
          </Field>
          <div>
            <div className="mb-1 text-xs font-medium text-muted">Icon</div>
            <div role="radiogroup" aria-label="Icon" className="flex flex-wrap gap-1">
              {DEVICE_ICON_KEYS.map((k) => {
                const Icon = iconFor(k);
                return (
                  <button key={k} role="radio" aria-checked={f.icon === k} aria-label={k} onClick={() => setF((s) => ({ ...s, icon: k }))}
                    className={`rounded-lg p-1.5 ${f.icon === k ? "bg-cyan/20 text-cyan ring-1 ring-cyan" : "text-muted hover:bg-surface-strong"}`}>
                    <Icon size={16} aria-hidden />
                  </button>
                );
              })}
            </div>
          </div>
          {rated > 0 && duty > 0 && (
            <p className="tnum col-span-2 rounded-xl border border-line bg-surface p-3 text-sm text-muted">
              Effective power: <strong className="text-fg">{wattsLabel(effectiveWatts({ ratedW: rated, dutyCycle: Math.min(duty, 1) }))}</strong>
              {duty < 1 && ` (${wattsLabel(rated)} × ${Math.round(duty * 100)}%)`}. Energy is estimated from this, not measured.
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
