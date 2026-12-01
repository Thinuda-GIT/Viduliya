import { Calculator, Gauge, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

export type Provenance = "measured" | "estimated" | "calculated";

const styles: Record<Provenance, string> = {
  measured: "text-emerald border-emerald/40 bg-emerald/10",
  estimated: "text-amber border-amber/40 bg-amber/10",
  calculated: "text-cyan border-cyan/40 bg-cyan/10",
};
const icons = { measured: Gauge, estimated: Sparkles, calculated: Calculator };

/**
 * Every number is labelled with where it came from. Icon + text, never colour alone.
 */
export function Badge({ kind }: { kind: Provenance }) {
  const { t } = useTranslation();
  const Icon = icons[kind];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${styles[kind]}`}>
      <Icon size={12} aria-hidden />
      {t(`common.${kind}`)}
    </span>
  );
}
