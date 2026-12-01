/**
 * The bundled tariff file, validated at startup. If the bundled file ever fails validation
 * the app refuses to show money rather than show wrong money.
 */
import raw from "../../../tariffs/lk-tariffs.json";
import { parseTariffFile, type BandedTariff, type TariffFile, type TouTariff } from "./schema";
import { tariffInForce } from "./engine";

export const bundledTariffFile: TariffFile = parseTariffFile(raw);

/** The banded domestic tariff in force at `ms` (default: now). */
export function domesticAt(file: TariffFile, ms = Date.now()): BandedTariff {
  const t = tariffInForce<BandedTariff>(file.tariffs, "domestic", ms);
  if (!t) throw new Error("No domestic tariff in force");
  return t;
}

/** The D-TOU tariff in force at `ms` (default: now), if any. */
export function touAt(file: TariffFile, ms = Date.now()): TouTariff | undefined {
  return tariffInForce<TouTariff>(file.tariffs, "domestic_tou", ms);
}

/** The SSCL levy definition from the file. */
export function ssclOf(file: TariffFile) {
  return file.levies.find((l) => l.id === "sscl");
}
