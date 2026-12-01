/**
 * Settings for the This-PC monitor (profile and calibration), privacy (opt-in app tagging
 * and its rules), and background behaviour (tray, notifications, daily summary).
 */
import { Gauge, Plus, Trash } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAction, useNow, usePurposes } from "@/app/data";
import { wattsLabel } from "@/app/format";
import { useLive } from "@/app/live";
import * as nat from "@/app/native";
import { defaultProfile, useApp, type PcProfile } from "@/app/store";
import { Dialog } from "@/components/Dialog";
import { Button, Field, Input, Select } from "@/components/Form";
import { GlassCard } from "@/components/GlassCard";
import { Segmented } from "@/components/Segmented";
import { toast } from "@/components/Toaster";
import { Toggle } from "@/components/Toggle";
import { useQuery } from "@tanstack/react-query";
import { getRepo } from "@/db";

export function PcSettings() {
  const { settings, setSetting } = useApp();
  const paused = useLive((s) => s.paused);
  const hasBattery = useLive((s) => s.hasBattery);
  const [calibrating, setCalibrating] = useState(false);
  const p = settings.pcProfile ?? defaultProfile("laptop");
  const setP = (patch: Partial<PcProfile>) => setSetting("pcProfile", { ...p, ...patch });
  const num = (k: keyof PcProfile, min: number, max: number) => (e: { target: { value: string } }) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= min && v <= max) setP({ [k]: v, calibratedAt: k === "idleW" || k === "loadW" ? null : p.calibratedAt });
  };

  return (
    <>
      <GlassCard title="This PC" className="xl:col-span-2">
        {!nat.native && <p className="mb-4 text-sm text-amber">Power readings need the desktop app; these settings are saved but have no effect in a browser.</p>}
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <Toggle id="pc-monitor" checked={settings.pcMonitor} onChange={(v) => setSetting("pcMonitor", v)} label="Track this computer's power"
              help="Every 2 seconds. On battery the reading is measured; on AC power it is estimated." />
            <Toggle id="pc-paused" checked={paused} onChange={(v) => { useLive.getState().set({ paused: v }); void nat.setTrackingPaused(v); }}
              label="Pause tracking" help="Also in the tray menu. Paused time adds no energy." />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium">This computer is a</div>
                <p className="text-xs text-muted">{hasBattery === null ? "" : hasBattery ? "A battery was detected." : "No battery detected."}</p>
              </div>
              <Segmented label="Computer type" value={p.kind}
                onChange={(k) => setSetting("pcProfile", defaultProfile(k))}
                options={[{ value: "laptop" as const, label: "Laptop" }, { value: "desktop" as const, label: "Desktop" }]} />
            </div>
          </div>
          <div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Idle watts">{(id) => <Input id={id} type="number" min={1} value={p.idleW} onChange={num("idleW", 1, 2000)} />}</Field>
              <Field label="Full-load watts">{(id) => <Input id={id} type="number" min={1} value={p.loadW} onChange={num("loadW", 1, 3000)} />}</Field>
              {p.kind === "desktop" && <Field label="Monitor add-on watts">{(id) => <Input id={id} type="number" min={0} value={p.monitorW} onChange={num("monitorW", 0, 500)} />}</Field>}
              <Field label="Charger efficiency (%)" help="Used to turn the battery's charge rate into wall power.">
                {(id) => <Input id={id} type="number" min={50} max={100} value={Math.round(p.chargerEfficiency * 100)}
                  onChange={(e) => { const v = Number(e.target.value); if (v >= 50 && v <= 100) setP({ chargerEfficiency: v / 100 }); }} />}
              </Field>
            </div>
            <p className="tnum mt-3 text-xs text-muted">
              On AC: estimate = idle + (load − idle) × CPU load{p.kind === "desktop" ? " + monitor" : ""}.{" "}
              {p.calibratedAt ? `Calibrated ${new Date(p.calibratedAt).toLocaleDateString("en-GB")}.` : "Using typical values; calibrate for a better estimate."}
            </p>
            <Button className="mt-3" onClick={() => setCalibrating(true)} disabled={!nat.native || p.kind !== "laptop"}>
              <Gauge size={15} aria-hidden /> Calibrate on battery
            </Button>
            {p.kind !== "laptop" && <p className="mt-1 text-xs text-faint">Calibration needs a battery. Desktops always use the estimate.</p>}
          </div>
        </div>
      </GlassCard>

      <PrivacyCard />

      <GlassCard title="Tray and notifications">
        <div className="space-y-4">
          <Toggle id="tray" checked={settings.closeToTray} onChange={(v) => setSetting("closeToTray", v)}
            label="Keep running in the tray when closed" help="Tracking continues. Quit from the tray icon's menu." />
          <Toggle id="notif" checked={settings.notifications} onChange={(v) => setSetting("notifications", v)}
            label="Notifications" help="Price cliff ahead and timers running past their limit." />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium">Daily summary</div>
              <p className="text-xs text-muted">A notification with today's cost.</p>
            </div>
            <div className="flex items-center gap-2">
              <Toggle id="daily" label="On" checked={settings.dailySummaryAt !== null} onChange={(v) => setSetting("dailySummaryAt", v ? "21:00" : null)} />
              {settings.dailySummaryAt !== null && (
                <Input aria-label="Daily summary time" type="time" value={settings.dailySummaryAt} className="!w-28"
                  onChange={(e) => e.target.value && setSetting("dailySummaryAt", e.target.value)} />
              )}
            </div>
          </div>
          <Button onClick={async () => toast[(await nat.notify("Viduli", "Notifications are working.")) ? "success" : "error"](nat.native ? "Test notification sent (if Windows allows it)." : "Notifications need the desktop app.")}>
            Send a test notification
          </Button>
        </div>
      </GlassCard>

      {calibrating && <CalibrationDialog profile={p} onClose={() => setCalibrating(false)} onSave={(idleW, loadW) => {
        setP({ idleW, loadW, calibratedAt: Date.now() });
        toast.success(`Calibrated: idle ${wattsLabel(idleW)}, full load ${wattsLabel(loadW)}.`);
      }} />}
    </>
  );
}

/* ------------------------------------------------------------------ */

function PrivacyCard() {
  const { settings, setSetting } = useApp();
  const purposes = (usePurposes().data ?? []).filter((p) => !p.archived);
  const rules = useQuery({ queryKey: ["appRules"], queryFn: async () => (await getRepo()).listAppRules() }).data ?? [];
  const act = useAction();
  const [exe, setExe] = useState("");
  const [pid, setPid] = useState("");
  const latest = useLive((s) => s.samples.at(-1)?.process);

  return (
    <GlassCard title="Privacy and app tagging">
      <Toggle id="fg" checked={settings.foregroundTracking} onChange={(v) => setSetting("foregroundTracking", v)}
        label="Tag this PC's energy by the app in front"
        help="Off by default. Reads only the program's file name (like code.exe), never window titles, documents or web addresses. Nothing leaves this computer." />
      {settings.foregroundTracking && latest && <p className="mt-2 text-xs text-muted">Right now: <code>{latest}</code></p>}
      <p className="mt-4 mb-2 text-xs text-muted">Program → purpose. No keyboard or mouse for 5 minutes counts as Idle; programs not listed use the This PC device's purpose.</p>
      <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {rules.map((r) => (
          <li key={r.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <code className="flex-1 truncate">{r.processName}</code>
            <Select aria-label={`Purpose for ${r.processName}`} value={r.purposeId} className="!w-40 !py-1"
              onChange={(e) => act((x) => x.upsertAppRule(r.processName, Number(e.target.value)))}>
              {purposes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <button aria-label={`Remove ${r.processName}`} onClick={() => act((x) => x.deleteAppRule(r.id))} className="rounded-lg p-1 text-muted hover:text-rose"><Trash size={14} /></button>
          </li>
        ))}
      </ul>
      <form className="mt-3 flex gap-2" onSubmit={(e) => {
        e.preventDefault();
        const name = exe.trim().toLowerCase();
        if (!/^[\w .()-]+\.exe$/i.test(name) || !pid) return toast.error('Enter a program file name ending in .exe, like "photoshop.exe", and pick a purpose.');
        void act((x) => x.upsertAppRule(name, Number(pid)), `Rule added for ${name}`);
        setExe("");
      }}>
        <Input aria-label="Program file name" placeholder="program.exe" value={exe} onChange={(e) => setExe(e.target.value)} />
        <Select aria-label="Purpose" value={pid} onChange={(e) => setPid(e.target.value)} className="!w-40">
          <option value="">Purpose…</option>
          {purposes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Button type="submit"><Plus size={15} aria-hidden /> Add</Button>
      </form>
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */

const PHASE_MS = 120_000;
const SETTLE_MS = 10_000;

/**
 * Calibration on battery: 2 minutes idle, then 2 minutes under the built-in load test.
 * The battery's discharge rate is a real measurement, so the averages become idleW/loadW.
 */
function CalibrationDialog({ profile, onClose, onSave }: { profile: PcProfile; onClose(): void; onSave(idle: number, load: number): void }) {
  const now = useNow(500);
  const samples = useLive((s) => s.samples);
  const latest = samples.at(-1);
  const onBattery = !!latest && latest.onBattery && now - latest.ts < 10_000;
  const [phase, setPhase] = useState<"intro" | "idle" | "load" | "done" | "failed">("intro");
  const started = useRef(0);
  const collected = useRef<{ idle: number[]; load: number[] }>({ idle: [], load: [] });
  const [result, setResult] = useState<{ idle: number; load: number } | null>(null);
  const [error, setError] = useState("");

  // Collect battery samples for the current phase (after a settling period).
  const lastTs = useRef(0);
  useEffect(() => {
    if (phase !== "idle" && phase !== "load") return;
    for (const s of samples) {
      if (s.ts <= lastTs.current) continue;
      lastTs.current = s.ts;
      if (!s.onBattery || s.source !== "battery") { fail("The charger was plugged in. Calibration needs the laptop on battery the whole time."); return; }
      if (s.ts - started.current > SETTLE_MS) collected.current[phase].push(s.watts);
    }
  }, [samples, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Advance phases.
  useEffect(() => {
    if (phase === "idle" && now - started.current >= PHASE_MS) {
      started.current = Date.now();
      setPhase("load");
      void nat.runLoadTest(PHASE_MS / 1000 + 5);
    } else if (phase === "load" && now - started.current >= PHASE_MS) {
      void nat.stopLoadTest();
      const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
      const { idle, load } = collected.current;
      if (idle.length < 20 || load.length < 20) return fail("Not enough battery readings were collected. Windows may not report the discharge rate on this laptop.");
      const r = { idle: Math.round(avg(idle) * 10) / 10, load: Math.round(avg(load) * 10) / 10 };
      if (r.load <= r.idle) return fail(`Full load (${r.load} W) wasn't higher than idle (${r.idle} W), so the result isn't usable.`);
      setResult(r);
      setPhase("done");
    }
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => void nat.stopLoadTest(), []);

  function fail(msg: string) {
    void nat.stopLoadTest();
    setError(msg);
    setPhase("failed");
  }
  const start = () => {
    collected.current = { idle: [], load: [] };
    lastTs.current = Date.now();
    started.current = Date.now();
    setPhase("idle");
  };
  const progress = phase === "idle" || phase === "load" ? Math.min(1, (now - started.current) / PHASE_MS) : 0;

  return (
    <Dialog open title="Calibrate on battery" onClose={onClose}
      footer={<>
        <Button onClick={onClose}>{phase === "done" ? "Discard" : "Cancel"}</Button>
        {phase === "intro" && <Button variant="primary" disabled={!onBattery} onClick={start}>Start (4 minutes)</Button>}
        {phase === "failed" && <Button variant="primary" disabled={!onBattery} onClick={start}>Try again</Button>}
        {phase === "done" && result && <Button variant="primary" onClick={() => { onSave(result.idle, result.load); onClose(); }}>Save</Button>}
      </>}>
      {phase === "intro" && (
        <div className="space-y-3 text-sm">
          <p>On battery, Windows reports how fast the battery drains, which is a real measurement. Viduli measures 2 minutes with the laptop idle, then 2 minutes with a built-in load test that keeps every CPU core busy. The two averages replace the typical {wattsLabel(profile.idleW)} / {wattsLabel(profile.loadW)} used for the AC estimate.</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            <li>Unplug the charger and keep it unplugged.</li>
            <li>Close other programs and leave the keyboard and mouse alone during the idle part.</li>
            <li>The fan may get loud during the load part. That's expected.</li>
          </ul>
          <p className={onBattery ? "text-emerald" : "text-rose"}>
            {onBattery ? `On battery · ${wattsLabel(latest!.watts)} now (measured)` : "Not on battery. Unplug the charger to begin."}
          </p>
        </div>
      )}
      {(phase === "idle" || phase === "load") && (
        <div className="space-y-3 text-sm">
          <p className="font-medium">{phase === "idle" ? "Step 1 of 2: idle. Please don't touch anything." : "Step 2 of 2: full load. The load test is running."}</p>
          <div className="h-2 rounded-full bg-surface-strong"><div className="h-2 rounded-full bg-cyan transition-[width]" style={{ width: `${progress * 100}%` }} /></div>
          <p className="tnum text-muted">{Math.ceil((PHASE_MS * (1 - progress)) / 1000)} s left · now {latest ? wattsLabel(latest.watts) : "—"} · {collected.current[phase].length} readings</p>
        </div>
      )}
      {phase === "done" && result && (
        <p className="tnum text-sm">Measured idle <strong>{wattsLabel(result.idle)}</strong> and full load <strong>{wattsLabel(result.load)}</strong>. Save to use these for the AC estimate.</p>
      )}
      {phase === "failed" && <p className="text-sm text-rose">{error}</p>}
    </Dialog>
  );
}
