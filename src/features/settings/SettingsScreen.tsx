/**
 * Settings (Phase 1 subset): theme, language, tariff category, SSCL, billing cycle day and
 * pro-rating. The rest of section 5.2's settings arrive with their phases.
 */
import { useTranslation } from "react-i18next";
import { APP_NAME, APP_NAME_SI, APP_VERSION } from "@/app/constants";
import { useApp, type Settings } from "@/app/store";
import { GlassCard } from "@/components/GlassCard";
import { Segmented } from "@/components/Segmented";
import { Toggle } from "@/components/Toggle";
import { useTariffFile } from "@/app/tariffs";
import { LANGUAGES } from "@/i18n";
import { PcSettings } from "./PcSettings";
import { SystemSettings } from "./SystemSettings";
import { PurposesCard } from "./PurposesCard";

export function SettingsScreen() {
  const { t } = useTranslation();
  const { settings, setSetting } = useApp();

  return (
    <div className="space-y-5 pt-2">
      <h1 className="text-2xl font-semibold">{t("settings.title")}</h1>

      <div className="grid gap-5 xl:grid-cols-2">
        <GlassCard title="Appearance">
          <div className="space-y-5">
            <Field label={t("settings.theme")}>
              <Segmented label={t("settings.theme")} value={settings.theme} onChange={(v) => setSetting("theme", v)}
                options={[{ value: "dark", label: t("settings.dark") }, { value: "light", label: t("settings.light") }]} />
            </Field>
            <Field label={t("settings.language")} help="Main screens are translated; some detailed text is still in English. Translations await review by native speakers.">
              <Segmented label={t("settings.language")} value={settings.language} onChange={(v) => setSetting("language", v as Settings["language"])}
                options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} />
            </Field>
          </div>
        </GlassCard>

        <GlassCard title={t("settings.tariffCategory")}>
          <div className="space-y-5">
            <Field label={t("settings.tariffCategory")} help="Your bill shows which tariff you are on. Most households are on Domestic.">
              <Segmented label={t("settings.tariffCategory")} value={settings.tariffCategory}
                onChange={(v) => setSetting("tariffCategory", v)}
                options={[{ value: "domestic", label: "Domestic" }, { value: "domestic_tou", label: "Time-of-Use" }]} />
            </Field>
            <Toggle id="set-sscl" checked={settings.ssclOn} onChange={(v) => setSetting("ssclOn", v)}
              label={t("settings.sscl")} help={t("settings.ssclHelp")} />
            <Field label={t("settings.cycleDay")} help="The day your meter is usually read. Default: the 1st.">
              <input
                type="number" min={1} max={28} value={settings.cycleDay}
                onChange={(e) => setSetting("cycleDay", Math.min(28, Math.max(1, Math.round(Number(e.target.value) || 1))))}
                className="tnum w-20 rounded-xl border border-line bg-surface-strong px-3 py-1.5 outline-none focus:border-cyan"
                aria-label={t("settings.cycleDay")}
              />
            </Field>
            <Toggle id="set-prorate" checked={settings.prorateBy30} onChange={(v) => setSetting("prorateBy30", v)}
              label={t("settings.prorate")} help={t("settings.prorateHelp")} />
          </div>
        </GlassCard>

        <PcSettings />

        <PurposesCard />

        <SystemSettings />

        <GlassCard title={t("settings.about")} className="xl:col-span-2">
          <div className="flex flex-wrap items-start gap-5">
            <img src="/icon.svg" alt="" className="h-16 w-16" />
            <div className="max-w-2xl space-y-2 text-sm">
              <div className="text-lg font-semibold">{APP_NAME} <span className="text-muted">({APP_NAME_SI})</span> <span className="tnum text-sm text-faint">v{APP_VERSION}</span></div>
              <p className="text-muted">A free, local-first electricity tracker for Sri Lankan homes. Your data stays on this computer.</p>
              <p className="font-medium">What is measured and what is estimated</p>
              <ul className="list-disc space-y-1 pl-5 text-muted">
                <li>Software can measure only the computer it runs on, and only reliably on battery, where Windows reports the discharge rate. On AC power, this computer's draw is <em>estimated</em>.</li>
                <li>Software cannot measure a fan, fridge, AC or kettle. Their energy is rated watts × time, an <em>estimate</em>, unless a smart plug is connected.</li>
                <li>Your monthly total will differ from your electricity meter. Enter meter readings to see the untracked gap.</li>
              </ul>
              <p className="tnum text-xs text-faint">Tariff data updated {useTariffFile().updatedAt}.</p>
            </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="text-sm font-medium">{label}</div>
        {help && <p className="mt-0.5 max-w-xs text-xs text-muted">{help}</p>}
      </div>
      {children}
    </div>
  );
}
