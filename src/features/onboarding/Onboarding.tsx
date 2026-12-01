/**
 * First-run onboarding (section 5.4):
 *  1. Welcome and what is measured vs. estimated.
 *  2. Tariff: Domestic or D-TOU, billing cycle day, optional meter reading.
 *  3. This PC: laptop or desktop, battery detected, calibration offered later.
 *  4. Devices: pick from the preset library with editable watts.
 */
import { useTranslation } from "react-i18next";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Gauge, Sparkles } from "lucide-react";
import { useState } from "react";
import { useAction, usePurposes } from "@/app/data";
import { wattsLabel } from "@/app/format";
import { useLive } from "@/app/live";
import { native } from "@/app/native";
import { APP_NAME, APP_NAME_SI } from "@/app/constants";
import { defaultProfile, useApp } from "@/app/store";
import { Badge } from "@/components/Badge";
import { Button, Field, Input } from "@/components/Form";
import { GlassCard } from "@/components/GlassCard";
import { iconFor } from "@/components/icons";
import { Segmented } from "@/components/Segmented";
import { PRESETS, PRESET_NOTE } from "@/core/presets";
import { LANGUAGES } from "@/i18n";

const STEPS = ["welcome", "tariff", "pc", "devices"] as const;

export function Onboarding() {
  const { t } = useTranslation();
  const { settings, setSetting, navigate } = useApp();
  const purposes = usePurposes().data ?? [];
  const act = useAction();
  const hasBattery = useLive((s) => s.hasBattery);
  const latest = useLive((s) => s.samples.at(-1));
  const [step, setStep] = useState(0);
  const [meter, setMeter] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({ "ceiling-fan": "67.5", "led-bulb": "10.5", fridge: "175", router: "10" });

  const finish = async () => {
    const v = Number(meter);
    await act(async (r) => {
      if (v > 0) await r.addMeterReading({ readAt: Date.now(), readingKwh: v, note: "Added during setup" });
      for (const [key, watts] of Object.entries(picked)) {
        const p = PRESETS.find((x) => x.key === key)!;
        await r.createDevice({
          name: p.name, icon: p.icon, category: p.category, room: null, ratedW: Number(watts) > 0 ? Number(watts) : p.defaultW,
          standbyW: 0, dutyCycle: p.dutyCycle, source: "rated", maxSessionHours: p.maxSessionHours,
          defaultPurposeId: purposes.find((x) => x.name === p.purpose && x.isDefault)?.id ?? null,
        });
      }
    }, Object.keys(picked).length ? `Added ${Object.keys(picked).length} devices` : undefined);
    setSetting("onboarded", true);
    navigate("dashboard");
  };

  return (
    <div className="mx-auto max-w-3xl pt-6">
      <ol className="mb-6 flex items-center gap-2" aria-label="Setup steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span aria-current={i === step ? "step" : undefined}
              className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-semibold ${i < step ? "border-cyan bg-cyan text-[#04121a]" : i === step ? "border-cyan text-cyan" : "border-line text-faint"}`}>
              {i < step ? <Check size={14} /> : i + 1}
            </span>
            <span className={`text-sm ${i === step ? "font-semibold" : "text-muted"}`}>{t(`onboarding.steps.${s}`)}</span>
            {i < STEPS.length - 1 && <span className="h-px flex-1 bg-line" aria-hidden />}
          </li>
        ))}
      </ol>

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.2 }}>
          {step === 0 && (
            <GlassCard>
              <div className="flex items-center gap-4">
                <img src="/icon.svg" alt="" className="h-16 w-16" />
                <div>
                  <h1 className="text-2xl font-semibold">{t("onboarding.welcome", { name: APP_NAME })} <span className="text-muted">({APP_NAME_SI})</span></h1>
                  <p className="text-muted">{t("onboarding.tagline")}</p>
                </div>
              </div>
              <div className="mt-5">
                <Segmented label={t("settings.language")} value={settings.language} onChange={(v) => setSetting("language", v as typeof settings.language)}
                  options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} />
              </div>
              <h2 className="mt-6 mb-2 font-semibold">{t("onboarding.honestyTitle")}</h2>
              <ul className="space-y-3 text-sm">
                <li className="flex gap-3"><Badge kind="measured" /><span>{t("onboarding.battery")}</span></li>
                <li className="flex gap-3"><Badge kind="estimated" /><span>{t("onboarding.ac")}</span></li>
                <li className="flex gap-3"><Badge kind="estimated" /><span>{t("onboarding.appliances")}</span></li>
                <li className="flex gap-3"><Sparkles size={16} className="mt-0.5 shrink-0 text-amber" aria-hidden /><span>{t("onboarding.meter")}</span></li>
              </ul>
              <p className="mt-4 text-xs text-faint">{t("onboarding.local")}</p>
            </GlassCard>
          )}

          {step === 1 && (
            <GlassCard title="Your tariff">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><div className="text-sm font-medium">Tariff on your bill</div><p className="text-xs text-muted">Most homes are on Domestic. Time-of-Use (D-TOU) has day, peak and off-peak rates.</p></div>
                  <Segmented label="Tariff" value={settings.tariffCategory} onChange={(v) => setSetting("tariffCategory", v)}
                    options={[{ value: "domestic" as const, label: "Domestic" }, { value: "domestic_tou" as const, label: "Time-of-Use" }]} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><div className="text-sm font-medium">Billing cycle starts on day</div><p className="text-xs text-muted">The day your meter is usually read. If unsure, leave it at 1.</p></div>
                  <Input aria-label="Billing cycle day" type="number" min={1} max={28} value={settings.cycleDay} className="!w-20"
                    onChange={(e) => setSetting("cycleDay", Math.min(28, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
                </div>
                <Field label="Current meter reading in kWh (optional)" help="Read it off your electricity meter. Add another later to compare tracked with metered.">
                  {(id) => <Input id={id} type="number" min={0} step="any" value={meter} onChange={(e) => setMeter(e.target.value)} placeholder="e.g. 12345.6" />}
                </Field>
              </div>
            </GlassCard>
          )}

          {step === 2 && (
            <GlassCard title="This computer">
              {!native ? (
                <p className="text-sm text-muted">Power readings need the desktop app. You can still track every other device.</p>
              ) : (
                <div className="space-y-4 text-sm">
                  <p>{hasBattery ? "A battery was found, so this looks like a laptop." : hasBattery === false ? "No battery was found, so this looks like a desktop." : "Checking for a battery…"}</p>
                  <Segmented label="Computer type" value={settings.pcProfile?.kind ?? (hasBattery === false ? "desktop" : "laptop")}
                    onChange={(k) => setSetting("pcProfile", defaultProfile(k))}
                    options={[{ value: "laptop" as const, label: "Laptop" }, { value: "desktop" as const, label: "Desktop" }]} />
                  {latest && (
                    <p className="tnum flex items-center gap-2">Right now: <strong>{wattsLabel(latest.watts)}</strong> <Badge kind={latest.source === "battery" ? "measured" : "estimated"} /></p>
                  )}
                  <p className="flex gap-2 text-muted"><Gauge size={16} className="mt-0.5 shrink-0" aria-hidden />
                    On a laptop you can calibrate later (Settings → This PC): 4 minutes on battery makes the plugged-in estimate much closer.</p>
                </div>
              )}
            </GlassCard>
          )}

          {step === 3 && (
            <GlassCard title="Devices in your home">
              <p className="mb-3 text-sm text-muted">Tick what you have and adjust the watts. {PRESET_NOTE}</p>
              <div className="grid gap-2 md:grid-cols-2">
                {PRESETS.map((p) => {
                  const on = p.key in picked;
                  const Icon = iconFor(p.icon);
                  return (
                    <div key={p.key} className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${on ? "border-cyan/60 bg-cyan/10" : "border-line bg-surface"}`}>
                      <input type="checkbox" id={`pre-${p.key}`} checked={on} className="h-4 w-4 accent-cyan-400"
                        onChange={() => setPicked((x) => { const n = { ...x }; if (on) delete n[p.key]; else n[p.key] = String(p.defaultW); return n; })} />
                      <Icon size={17} className="text-cyan" aria-hidden />
                      <label htmlFor={`pre-${p.key}`} className="min-w-0 flex-1 truncate text-sm">{p.name}</label>
                      {on && (
                        <span className="flex items-center gap-1 text-xs text-muted">
                          <Input aria-label={`${p.name} watts`} type="number" min={1} value={picked[p.key]} className="!w-20 !py-1"
                            onChange={(e) => setPicked((x) => ({ ...x, [p.key]: e.target.value }))} /> W
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </GlassCard>
          )}
        </motion.div>
      </AnimatePresence>

      <div className="mt-5 flex items-center justify-between">
        <Button onClick={() => (step === 0 ? setSetting("onboarded", true) : setStep(step - 1))}>{step === 0 ? t("onboarding.skip") : t("common.back")}</Button>
        {step < STEPS.length - 1
          ? <Button variant="primary" onClick={() => setStep(step + 1)}>{t("common.continue")}</Button>
          : <Button variant="primary" onClick={() => void finish()}>{t("onboarding.finish", { count: Object.keys(picked).length })}</Button>}
      </div>
    </div>
  );
}
