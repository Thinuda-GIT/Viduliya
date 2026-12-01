/**
 * Vetting a tariff file fetched from the project's GitHub repo (section 4.6).
 * A remote copy is accepted only if it passes the zod schema AND the acceptance figures,
 * and is not older than the bundled file. Otherwise the last good copy stays in use.
 */
import { runAcceptance } from "./acceptance";
import { tariffFileSchema, type TariffFile } from "./schema";

export type Vetted = { ok: true; file: TariffFile } | { ok: false; errors: string[] };

export function vetTariffFile(json: unknown, bundled: TariffFile): Vetted {
  const parsed = tariffFileSchema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`) };
  }
  const file = parsed.data;
  if (file.country !== bundled.country || file.currency !== bundled.currency) {
    return { ok: false, errors: [`Expected ${bundled.country}/${bundled.currency}, got ${file.country}/${file.currency}`] };
  }
  if (file.updatedAt < bundled.updatedAt) {
    return { ok: false, errors: [`Remote file (${file.updatedAt}) is older than the bundled one (${bundled.updatedAt})`] };
  }
  // Every version id in the bundled file must still be there, with the same effective dates:
  // past sessions are priced with them.
  for (const t of bundled.tariffs) {
    const r = file.tariffs.find((x) => x.id === t.id);
    if (!r) return { ok: false, errors: [`Tariff version ${t.id} is missing`] };
    if (r.effectiveFrom !== t.effectiveFrom) return { ok: false, errors: [`Tariff version ${t.id} changed its effective date`] };
  }
  const fails = runAcceptance(file);
  if (fails.length) return { ok: false, errors: fails };
  return { ok: true, file };
}

/** Tariff versions in `next` that are new or changed compared with `prev`. */
export function changedVersions(prev: TariffFile, next: TariffFile) {
  return next.tariffs.filter((t) => {
    const p = prev.tariffs.find((x) => x.id === t.id);
    return !p || JSON.stringify(p) !== JSON.stringify(t);
  });
}
