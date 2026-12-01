/**
 * Settings → Tariff (table, effective date, source, check for updates, manual edit, reset),
 * Updates and startup, and Your data (backup, restore, CSV export).
 */
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileJson, FileSpreadsheet, RefreshCw, RotateCcw, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { APP_VERSION } from "@/app/constants";
import { useDevices, useNow, usePricing, usePurposes, useSessions } from "@/app/data";
import { dateOf, timeOf } from "@/app/format";
import { native } from "@/app/native";
import { autostartEnabled, openTextFile, saveTextFile, setAutostart, updatesEnabled, useUpdates } from "@/app/services";
import { useApp } from "@/app/store";
import { useTariffs } from "@/app/tariffs";
import { ExternalLink } from "@/components/ExternalLink";
import { Dialog } from "@/components/Dialog";
import { Button } from "@/components/Form";
import { GlassCard } from "@/components/GlassCard";
import { toast } from "@/components/Toaster";
import { Toggle } from "@/components/Toggle";
import { makeBackup, parseBackup, toCsv, type Backup } from "@/core/backup";
import { sessionEnd } from "@/core/energy/projections";
import { bundledTariffFile, domesticAt } from "@/core/tariff/data";
import { roundRs } from "@/core/tariff/money";
import { getRepo, loadSettings, saveSetting } from "@/db";

const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

export function SystemSettings() {
  return (
    <>
      <TariffCard />
      <UpdatesCard />
      <DataCard />
    </>
  );
}

/* ------------------------------------------------------------------ */

function TariffCard() {
  const { file, origin, remoteFetchedAt, lastCheck, checkForUpdates, setCustom, resetToOfficial } = useTariffs();
  const [checking, setChecking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const d = domesticAt(file);

  return (
    <GlassCard title="Tariff data" className="xl:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 text-sm">
          <p>
            <strong>{d.name}</strong>, effective {fmtDate(d.effectiveFrom)} <span className="text-muted">({d.id})</span>
          </p>
          <p className="text-muted">
            {origin === "bundled" && `Rates that came with this version of Viduli (updated ${file.updatedAt}).`}
            {origin === "remote" && `Latest official rates, downloaded ${remoteFetchedAt ? new Date(remoteFetchedAt).toLocaleString("en-GB") : ""}.`}
            {origin === "custom" && "You are using rates you edited by hand. Reset to official when PUCSL's file is published."}
          </p>
          {d.sourceUrl && <ExternalLink href={d.sourceUrl}>Source: {d.source ?? "PUCSL"}</ExternalLink>}
          {lastCheck && <p className="text-xs text-faint">{lastCheck.result} ({timeOf(lastCheck.at)})</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={checking} onClick={async () => { setChecking(true); toast.info(await checkForUpdates()); setChecking(false); }}>
            <RefreshCw size={15} className={checking ? "animate-spin" : ""} aria-hidden /> Check for new rates
          </Button>
          <Button onClick={() => { setText(JSON.stringify(file, null, 2)); setError(null); setEditing(true); }}>Edit manually</Button>
          {origin === "custom" && <Button variant="danger" onClick={async () => { await resetToOfficial(); toast.success("Back to the official rates."); }}><RotateCcw size={15} aria-hidden /> Reset to official</Button>}
        </div>
      </div>
      {editing && (
        <Dialog open wide title="Edit tariff data" onClose={() => setEditing(false)}
          footer={<>
            <Button onClick={() => setEditing(false)}>Cancel</Button>
            <Button onClick={() => setText(JSON.stringify(bundledTariffFile, null, 2))}>Load bundled file</Button>
            <Button variant="primary" onClick={async () => {
              const e = await setCustom(text);
              if (e) setError(e); else { setEditing(false); toast.success("Your edited rates are now in use."); }
            }}>Use these rates</Button>
          </>}>
          <p className="mb-3 text-sm text-muted">
            For a change PUCSL has announced but Viduli hasn't downloaded yet. Add a new version with its own <code>id</code> and <code>effectiveFrom</code>,
            and set the old version's <code>effectiveTo</code>; don't change past versions. See docs/TARIFF-UPDATE.md.
          </p>
          <textarea aria-label="Tariff JSON" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
            className="tnum h-[50vh] w-full rounded-xl border border-line bg-surface-strong p-3 font-mono text-xs outline-none focus:border-cyan" />
          {error && <pre className="mt-2 whitespace-pre-wrap text-xs text-rose">{error}</pre>}
        </Dialog>
      )}
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */

function UpdatesCard() {
  const { available, lastCheck, check, install } = useUpdates();
  const [checking, setChecking] = useState(false);
  const [auto, setAuto] = useState<boolean | null>(null);
  useEffect(() => { void autostartEnabled().then(setAuto).catch(() => setAuto(null)); }, []);

  return (
    <GlassCard title="Updates and startup">
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-medium">Viduli {APP_VERSION}</div>
            <p className="text-xs text-muted">
              {updatesEnabled ? "Checks at launch and once a day. Updates install only when you click." : "Automatic updates work in installed releases."}
            </p>
            {updatesEnabled && lastCheck && <p className="text-xs text-faint">{lastCheck.result}</p>}
          </div>
          {available ? (
            <Button variant="primary" onClick={() => void install()}><Download size={15} aria-hidden /> Install {available.version}</Button>
          ) : (
            <Button disabled={checking || !updatesEnabled} onClick={async () => { setChecking(true); toast.info(await check()); setChecking(false); }}>
              <RefreshCw size={15} className={checking ? "animate-spin" : ""} aria-hidden /> Check for updates
            </Button>
          )}
        </div>
        <Toggle id="autostart" checked={auto === true} label="Start with Windows"
          help={native ? "Off by default. Starts quietly in the tray." : "Needs the desktop app."}
          onChange={async (v) => {
            if (!native) return;
            try { await setAutostart(v); setAuto(v); toast.success(v ? "Viduli will start with Windows." : "Viduli won't start with Windows."); }
            catch (e) { toast.error(`Couldn't change this: ${e instanceof Error ? e.message : String(e)}`); }
          }} />
      </div>
    </GlassCard>
  );
}

/* ------------------------------------------------------------------ */

function DataCard() {
  const qc = useQueryClient();
  const now = useNow(60_000);
  const sessions = useSessions().data ?? [];
  const devices = useDevices().data ?? [];
  const purposes = usePurposes().data ?? [];
  const { pricer } = usePricing(sessions, now);
  const init = useApp((s) => s.init);
  const [restore, setRestore] = useState<Backup | null>(null);
  const stamp = dateOf(Date.now());

  const backup = async () => {
    try {
      const repo = await getRepo();
      const data = { ...(await repo.exportAll()), settings: await loadSettings() };
      const path = await saveTextFile(`viduli-backup-${stamp}.json`, JSON.stringify(makeBackup(data, APP_VERSION), null, 1), { name: "Viduli backup", extensions: ["json"] });
      if (path) toast.success(`Backup saved: ${path}`);
    } catch (e) { toast.error(`Backup failed: ${e instanceof Error ? e.message : String(e)}`); }
  };

  const pickRestore = async () => {
    try {
      const text = await openTextFile({ name: "Viduli backup", extensions: ["json"] });
      if (text) setRestore(parseBackup(text));
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)); }
  };

  const doRestore = async () => {
    if (!restore) return;
    try {
      const repo = await getRepo();
      await repo.importAll(restore.data);
      for (const [k, v] of Object.entries(restore.data.settings)) await saveSetting(k, v);
      await init();
      await qc.invalidateQueries();
      toast.success(`Restored the backup from ${new Date(restore.exportedAt).toLocaleString("en-GB")}.`);
    } catch (e) { toast.error(`Restore failed: ${e instanceof Error ? e.message : String(e)}`); }
    setRestore(null);
  };

  const csv = async () => {
    const name = (id: number, list: { id: number; name: string }[]) => list.find((x) => x.id === id)?.name ?? "";
    const rows = [...sessions].sort((a, b) => a.startedAt - b.startedAt).map((s) => {
      const p = pricer.price(s);
      return [
        dateOf(s.startedAt), timeOf(s.startedAt), s.endedAt === null ? "running" : `${dateOf(sessionEnd(s, now))} ${timeOf(sessionEnd(s, now))}`,
        name(s.deviceId, devices), name(s.purposeId, purposes), s.source, s.measured ? "Measured" : "Estimated",
        Math.round(s.avgW * 10) / 10, Math.round(p.kwh * 1000) / 1000, roundRs(p.avgCost).toFixed(2),
        pricer.summaryAt(s.startedAt).tariffId, s.note ?? "",
      ];
    });
    const text = toCsv(["date", "start", "end", "device", "purpose", "source", "measured_or_estimated", "avg_watts", "kwh", "cost_lkr_average_rate", "tariff_version", "note"], rows);
    const path = await saveTextFile(`viduli-sessions-${stamp}.csv`, text, { name: "CSV", extensions: ["csv"] });
    if (path) toast.success(`Exported ${rows.length} sessions.`);
  };

  return (
    <GlassCard title="Your data">
      <div className="space-y-3 text-sm">
        <p className="text-muted">
          Everything is stored on this computer{native ? <> in <code>%APPDATA%\lk.viduli.app</code></> : ""}. A backup is one file with all devices,
          sessions, schedules, meter readings and settings.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void backup()}><FileJson size={15} aria-hidden /> Back up</Button>
          <Button onClick={() => void pickRestore()}><Upload size={15} aria-hidden /> Restore…</Button>
          <Button onClick={() => void csv()} disabled={!sessions.length}><FileSpreadsheet size={15} aria-hidden /> Export sessions (CSV)</Button>
        </div>
        <p className="text-xs text-faint">The CSV prices each session at its cycle's average rate (as in History) and names the tariff version used.</p>
      </div>
      {restore && (
        <Dialog open title="Restore this backup?" onClose={() => setRestore(null)}
          footer={<><Button onClick={() => setRestore(null)}>Cancel</Button><Button variant="danger" onClick={() => void doRestore()}>Replace my data</Button></>}>
          <p className="text-sm">
            Backup from <strong>{new Date(restore.exportedAt).toLocaleString("en-GB")}</strong> (Viduli {restore.appVersion}):{" "}
            {restore.data.devices.length} devices, {restore.data.sessions.length} sessions, {restore.data.meterReadings.length} meter readings.
          </p>
          <p className="mt-3 text-sm text-rose">This replaces everything currently in Viduli and can't be undone. Back up first if you might want today's data.</p>
          <p className="mt-2 text-xs text-muted">Money isn't stored, so costs are recalculated from the backup's energy and the tariff versions in force at the time.</p>
        </Dialog>
      )}
    </GlassCard>
  );
}
