import type { LucideIcon } from "lucide-react";
import { GlassCard } from "./GlassCard";

/** Friendly placeholder for screens and lists with nothing to show yet. */
export function EmptyState({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <GlassCard className="flex flex-col items-center justify-center gap-3 py-16 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl border border-line bg-surface-strong">
        <Icon className="text-cyan" aria-hidden />
      </div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-md text-sm text-muted">{body}</p>
    </GlassCard>
  );
}
