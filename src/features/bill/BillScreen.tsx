/**
 * Bill & Tariff screen (Phase 1): tariff tables with source and effective date, an itemised
 * bill calculator, and a chart that shows the 60/180-unit price cliffs.
 * Every rupee figure here comes from the tariff engine and the bundled tariff file.
 */
import { AlertTriangle, Info } from "lucide-react";
import { ExternalLink } from "@/components/ExternalLink";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApp } from "@/app/store";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { Badge } from "@/components/Badge";
import { GlassCard } from "@/components/GlassCard";
import { Toggle } from "@/components/Toggle";
import { marginalCost, unitsToNextCliff } from "@/core/tariff/attribution";
import { domesticAt, ssclOf, touAt } from "@/core/tariff/data";
import { useTariffFile } from "@/app/tariffs";
import { bandCliffs, bill, type LevyOption } from "@/core/tariff/engine";
import { formatRs, formatUnits } from "@/core/tariff/money";
import type { BandedTariff } from "@/core/tariff/schema";

const MAX_UNITS = 300;

function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

export function BillScreen() {
  const { t } = useTranslation();
  const { settings, setSetting } = useApp();
  const [units, setUnits] = useState(100);

  const file = useTariffFile();
  const tariff = domesticAt(file);
  const tou = touAt(file);
  const sscl = ssclOf(file);
  const levy: LevyOption = { rate: sscl?.rate ?? 0, on: settings.ssclOn };

  const b = useMemo(() => bill(units, tariff, levy), [units, tariff, levy.on, levy.rate]);

  return (
    <div className="space-y-5 pt-2">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t("bill.title")}</h1>
          <p className="mt-1 text-sm text-muted">{t("bill.subtitle")}</p>
        </div>
        <div className="text-right text-xs text-muted">
          <div className="tnum">{t("bill.effective", { date: formatDate(tariff.effectiveFrom) })} · {tariff.id}</div>
          {tariff.sourceUrl && (
            <ExternalLink href={tariff.sourceUrl}>{t("bill.source")}: PUCSL</ExternalLink>
          )}
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Calculator units={units} setUnits={setUnits} tariff={tariff} levy={levy} b={b}
          onSscl={(v) => setSetting("ssclOn", v)} ssclPct={(levy.rate * 100).toFixed(1)} />
        <CliffChart units={units} tariff={tariff} levy={levy} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <TariffTable tariff={tariff} units={units} />
        <GlassCard title={t("bill.touTable")}>
          {tou ? (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-faint">
                <tr><th className="pb-2 font-medium">Period</th><th className="pb-2 font-medium">Hours</th><th className="pb-2 text-right font-medium">{t("bill.rate")}</th></tr>
              </thead>
              <tbody className="tnum">
                {tou.periods.map((p) => (
                  <tr key={p.name} className="border-t border-line">
                    <td className="py-2">{p.name}</td>
                    <td className="py-2 text-muted">{p.from}–{p.to}</td>
                    <td className="py-2 text-right">{formatRs(p.rate)}/kWh</td>
                  </tr>
                ))}
                <tr className="border-t border-line">
                  <td className="py-2">{t("bill.fixedCharge")}</td>
                  <td className="py-2 text-muted">per month</td>
                  <td className="py-2 text-right">{formatRs(tou.fixedCharge)}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-muted">No Time-of-Use tariff in force.</p>
          )}
          <div className="mt-4 rounded-xl border border-line bg-surface p-3">
            <div className="text-sm font-medium">{t("bill.touCompare")}</div>
            <p className="mt-1 text-xs text-muted">{t("bill.touCompareNote")}</p>
          </div>
        </GlassCard>
      </div>

      <p className="flex items-center gap-2 text-xs text-faint">
        <Info size={14} aria-hidden /> {t("bill.verifyNote")} {tariff.source}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Calculator({
  units, setUnits, tariff, levy, b, onSscl, ssclPct,
}: {
  units: number; setUnits(u: number): void; tariff: BandedTariff; levy: LevyOption;
  b: ReturnType<typeof bill>; onSscl(v: boolean): void; ssclPct: string;
}) {
  const { t } = useTranslation();
  const next = unitsToNextCliff(units, tariff);
  const jump = next ? marginalCost(next.cliff, 1, tariff, levy) : null;
  const block = tariff.bands[b.bandIndex];
  const bandLabel = (i: number) => {
    const lo = i === 0 ? 0 : tariff.bands[i - 1].maxMonthlyKwh! + 1;
    const hi = tariff.bands[i].maxMonthlyKwh;
    return hi === null ? `Above ${lo - 1} units` : `${lo}–${hi} units`;
  };

  return (
    <GlassCard title={t("bill.calculator")} action={<Badge kind="calculated" />}>
      <label htmlFor="units" className="text-sm text-muted">{t("bill.unitsUsed")}</label>
      <div className="mt-2 flex items-center gap-3">
        <input
          id="units"
          type="number"
          min={0}
          step="0.1"
          inputMode="decimal"
          value={Number.isFinite(units) ? units : ""}
          onChange={(e) => setUnits(Math.max(0, Number(e.target.value) || 0))}
          className="tnum w-32 rounded-xl border border-line bg-surface-strong px-3 py-2 text-2xl font-semibold outline-none focus:border-cyan"
        />
        <span className="text-sm text-muted">kWh ({formatUnits(units)})</span>
      </div>
      <input
        aria-label={t("bill.unitsUsed")}
        type="range" min={0} max={MAX_UNITS} step={1}
        value={Math.min(units, MAX_UNITS)}
        onChange={(e) => setUnits(Number(e.target.value))}
        className="mt-4 w-full"
      />

      <div className="mt-4 text-xs text-muted">
        {t("bill.band")}: <span className="font-medium text-fg">{bandLabel(b.bandIndex)}</span>
        {block && <span> · {block.blocks.length} blocks</span>}
      </div>

      <table className="mt-3 w-full text-sm">
        <thead className="text-left text-xs text-faint">
          <tr>
            <th className="pb-1 font-medium">{t("bill.block")}</th>
            <th className="pb-1 text-right font-medium">Units</th>
            <th className="pb-1 text-right font-medium">{t("bill.rate")}</th>
            <th className="pb-1 text-right font-medium">{t("bill.amount")}</th>
          </tr>
        </thead>
        <tbody className="tnum">
          {b.lines.filter((l) => l.kwh.gt(0)).map((l, i) => (
            <tr key={i} className="border-t border-line">
              <td className="py-1.5 text-muted">{l.fromKwh.isZero() ? 0 : l.fromKwh.plus(1).toNumber()}–{l.toKwh ? l.toKwh.toNumber() : "∞"}</td>
              <td className="py-1.5 text-right">{l.kwh.toDecimalPlaces(2).toString()}</td>
              <td className="py-1.5 text-right text-muted">{formatRs(l.rate)}</td>
              <td className="py-1.5 text-right">{formatRs(l.amount)}</td>
            </tr>
          ))}
          <Row label={t("bill.energyCharge")} value={formatRs(b.energy)} strong />
          <Row label={t("bill.fixedCharge")} value={formatRs(b.fixed)} />
          {levy.on && <Row label={t("bill.sscl")} value={formatRs(b.levy)} />}
        </tbody>
      </table>

      <div className="mt-4 flex items-baseline justify-between rounded-xl border border-amber/30 bg-amber/10 px-4 py-3">
        <span className="text-sm font-medium">{t("bill.total")}</span>
        <AnimatedNumber value={b.total.toNumber()} format={formatRs} className="text-3xl font-semibold text-amber" />
      </div>

      {next && jump && (
        <div className={`mt-3 flex gap-2 rounded-xl border px-3 py-2 text-xs ${next.units.lte(10) ? "border-rose/40 bg-rose/10" : "border-line bg-surface"}`}>
          <AlertTriangle size={16} className={`shrink-0 ${next.units.lte(10) ? "text-rose" : "text-muted"}`} aria-hidden />
          <span>
            <strong className="tnum">{formatUnits(next.units)}</strong> to the {next.cliff}-unit price cliff. Going from {next.cliff} to{" "}
            {next.cliff + 1} units adds <strong className="tnum">{formatRs(jump.cost)}</strong>, because every unit in the month
            is re-priced at the higher band and the fixed charge rises.
          </span>
        </div>
      )}

      <div className="mt-4 border-t border-line pt-4">
        <Toggle id="sscl" checked={levy.on} onChange={onSscl} label={t("bill.includeSscl", { rate: ssclPct })} help={t("settings.ssclHelp")} />
      </div>
    </GlassCard>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <tr className="border-t border-line">
      <td colSpan={3} className={`py-1.5 ${strong ? "font-medium" : "text-muted"}`}>{label}</td>
      <td className={`py-1.5 text-right ${strong ? "font-medium" : ""}`}>{value}</td>
    </tr>
  );
}

/* ------------------------------------------------------------------ */

function CliffChart({ units, tariff, levy }: { units: number; tariff: BandedTariff; levy: LevyOption }) {
  const { t } = useTranslation();
  const data = useMemo(() => {
    const out: { u: number; total: number }[] = [];
    for (let u = 0; u <= 250; u += 0.5) out.push({ u, total: bill(u, tariff, levy).total.toNumber() });
    return out;
  }, [tariff, levy.on, levy.rate]);
  const cliffs = bandCliffs(tariff);
  const current = bill(units, tariff, levy).total.toNumber();

  return (
    <GlassCard title={t("bill.cliffChart")}>
      <div className="h-72" role="img" aria-label={`Bill versus units from 0 to 250. The bill jumps at ${cliffs.join(" and ")} units.`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 16, bottom: 4, left: 8 }}>
            <defs>
              <linearGradient id="billFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#22D3EE" stopOpacity={0.45} />
                <stop offset="1" stopColor="#22D3EE" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="u" type="number" domain={[0, 250]} ticks={[0, 30, 60, 90, 120, 180, 250]}
              tick={{ fill: "var(--muted)", fontSize: 12 }} stroke="var(--line)" unit="" />
            <YAxis tickFormatter={(v: number) => `Rs ${(v / 1000).toFixed(0)}k`} tick={{ fill: "var(--muted)", fontSize: 12 }}
              stroke="var(--line)" width={56} />
            <Tooltip
              formatter={(v) => [formatRs(Number(v)), "Bill"]}
              labelFormatter={(u) => `${String(u)} units`}
              contentStyle={{ background: "var(--base)", border: "1px solid var(--line)", borderRadius: 12, color: "var(--fg)" }}
            />
            {cliffs.map((c) => (
              <ReferenceLine key={c} x={c} stroke="var(--color-rose)" strokeDasharray="4 4"
                label={{ value: `${c}-unit cliff`, position: "insideTopLeft", fill: "var(--color-rose)", fontSize: 11 }} />
            ))}
            <Area type="stepAfter" dataKey="total" stroke="#22D3EE" strokeWidth={2} fill="url(#billFill)" isAnimationActive={false} />
            {units <= 250 && <ReferenceDot x={units} y={current} r={6} fill="#FBBF24" stroke="var(--base)" strokeWidth={2} />}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-3 text-xs text-muted">{t("bill.cliffNote")} The amber dot is your calculator value.</p>
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */

function TariffTable({ tariff, units }: { tariff: BandedTariff; units: number }) {
  const { t } = useTranslation();
  const active = bill(units, tariff);
  return (
    <GlassCard title={t("bill.tariffTable")}>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-faint">
          <tr>
            <th className="pb-2 font-medium">{t("bill.band")}</th>
            <th className="pb-2 font-medium">{t("bill.block")}</th>
            <th className="pb-2 text-right font-medium">{t("bill.rate")}</th>
            <th className="pb-2 text-right font-medium">{t("bill.fixedCharge")}</th>
          </tr>
        </thead>
        <tbody className="tnum">
          {tariff.bands.map((band, bi) => {
            const lo = bi === 0 ? 0 : tariff.bands[bi - 1].maxMonthlyKwh! + 1;
            let prev = 0;
            return band.blocks.map((blk, ki) => {
              const from = prev === 0 ? 0 : prev + 1;
              if (blk.upToKwh !== null) prev = blk.upToKwh;
              const isActive = active.bandIndex === bi;
              return (
                <tr key={`${bi}-${ki}`} className={`${ki === 0 ? "border-t-2" : "border-t"} border-line ${isActive ? "bg-cyan/5" : ""}`}>
                  <td className="py-1.5 text-muted">
                    {ki === 0 && (band.maxMonthlyKwh === null ? `Above ${lo - 1}` : `${lo}–${band.maxMonthlyKwh}`)}
                    {ki === 0 && isActive && <span className="ml-2 rounded-full bg-cyan/15 px-1.5 text-[10px] font-semibold text-cyan">YOU</span>}
                  </td>
                  <td className="py-1.5">{blk.upToKwh === null ? `Above ${from - 1}` : `${from}–${blk.upToKwh}`}</td>
                  <td className="py-1.5 text-right">{formatRs(blk.rate)}</td>
                  <td className="py-1.5 text-right text-muted">{blk.fixedCharge === null ? "—" : formatRs(blk.fixedCharge)}</td>
                </tr>
              );
            });
          })}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-muted">
        The month's total picks the band, and the band prices every unit. The fixed charge is that of the highest block reached.
      </p>
    </GlassCard>
  );
}
