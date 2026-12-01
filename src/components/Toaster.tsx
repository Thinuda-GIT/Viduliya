/** Friendly toasts. `toast.error(...)` from anywhere; <Toaster/> renders them. */
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CircleCheck, Info, X } from "lucide-react";
import { create } from "zustand";

type Kind = "success" | "error" | "info";
interface Toast { id: number; kind: Kind; text: string }

const useToasts = create<{ items: Toast[]; push(k: Kind, t: string): void; dismiss(id: number): void }>((set) => ({
  items: [],
  push: (kind, text) => {
    const id = Date.now() + Math.random();
    set((s) => ({ items: [...s.items.slice(-3), { id, kind, text }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), kind === "error" ? 7000 : 3500);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}));

export const toast = {
  success: (t: string) => useToasts.getState().push("success", t),
  error: (t: string) => useToasts.getState().push("error", t),
  info: (t: string) => useToasts.getState().push("info", t),
};

const icon = { success: CircleCheck, error: AlertTriangle, info: Info };
const color = { success: "text-emerald", error: "text-rose", info: "text-cyan" };

export function Toaster() {
  const { items, dismiss } = useToasts();
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-5 z-50 flex w-96 flex-col gap-2">
      <AnimatePresence>
        {items.map((t) => {
          const Icon = icon[t.kind];
          return (
            <motion.div key={t.id} layout initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }}
              role={t.kind === "error" ? "alert" : "status"}
              className="glass pointer-events-auto flex items-start gap-3 !rounded-2xl bg-surface-strong px-4 py-3 text-sm">
              <Icon size={18} className={`mt-0.5 shrink-0 ${color[t.kind]}`} aria-hidden />
              <span className="flex-1">{t.text}</span>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-muted hover:text-fg"><X size={16} /></button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
