/**
 * Prices a hypothetical or about-to-be-saved session three ways (section 4.4):
 * average-rate (default), marginal ("what this session added") and the rate right now.
 */
import { AlertTriangle } from "lucide-react";
import { useMemo } from "react";
import { usePricingSettings, useSessions } from "@/app/data";
import { Badge } from "@/components/Badge";
import type { Session } from "@/core/model";
import { makePricer, summarizeCycle } from "@/core/energy/projections";
import { explainCliff } from "@/core/tariff/attribution";
import { useTariffFile } from "@/app/tariffs";
import { formatKwh, formatRs, formatUnits } from "@/core/tariff/money";

interface Props {
  watts: number;
  startMs: number;
  endMs: number;
  /** Measured sessions get a Measured badge; rated ones are estimates. */
  measured?: boolean;
  /** Existing session being edited: excluded so it is not counted twice. */
  excludeId?: number;
}

export function CostPreview({ watts, startMs, endMs, measured = false, excludeId }: Props) {
  const sessions = useSessions().data;
  const ps = usePricingSettings();
  const file = useTariffFile();

  const r = useMemo(() => {
    if (!(watts > 0) || !(endMs > startMs)) return null;
    const now = Math.max(Date.now(), endMs);
    const hypo: Session = {
      id: -1, deviceId: -1, purposeId: -1, startedAt: startMs, endedAt: endMs, avgW: watts, energyWh: null,
      source: "manual", measured, note: null, scheduleId: null, scheduleDate: null, createdAt: 0, updatedAt: 0,
    };
    const all = [...(sessions ?? []).filter((s) => s.id !== excludeId), hypo];
    const pricer = makePricer(all, now, ps, file.tariffs);
    const p = pricer.price(hypo);
    const m = pricer.marginal(hypo);
    const cycle = summarizeCycle(all, now, ps, file.tariffs, startMs);
    return { p, m, cycle };
  }, [watts, startMs, endMs, measured, excludeId, sessions, ps, file]);

  if (!r) return <p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">Enter watts and a duration to see the cost.</p>;
  const cliff = explainCliff(r.m, r.p.kwh, formatRs);

  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="tnum text-sm">
          <strong>{formatKwh(r.p.kwh)}</strong> <span className="text-muted">({formatUnits(r.p.kwh)})</span>
        </span>
        <Badge kind={measured ? "measured" : "estimated"} />
      </div>
      <dl className="tnum grid grid-cols-3 gap-3 text-sm">
        <div className="rounded-lg border border-amber/30 bg-amber/10 p-2">
          <dt className="text-xs text-muted">Average-rate cost</dt>
          <dd className="text-lg font-semibold text-amber">{formatRs(r.p.avgCost)}</dd>
        </div>
        <div className="rounded-lg border border-line p-2">
          <dt className="text-xs text-muted">Marginal cost</dt>
          <dd className={`text-lg font-semibold ${r.m.crossedCliff !== null ? "text-rose" : ""}`}>{formatRs(r.m.cost)}</dd>
        </div>
        <div className="rounded-lg border border-line p-2">
          <dt className="text-xs text-muted">Rate now</dt>
          <dd className="text-lg font-semibold">{formatRs(r.cycle.rateNow)}<span className="text-xs font-normal text-muted">/kWh</span></dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-muted">
        Average rate: {formatRs(r.cycle.avgRate)}/kWh, from a projected cycle of {formatUnits(r.cycle.projectedKwh)}
        {" "}({formatRs(r.cycle.projectedBill.total)}). Marginal: what this session adds on top of the {formatUnits(r.m.baseKwh)} already used this cycle.
      </p>
      {cliff && (
        <p className="mt-2 flex gap-2 rounded-lg border border-rose/40 bg-rose/10 p-2 text-xs">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-rose" aria-hidden /> {cliff}
        </p>
      )}
    </div>
  );
}

