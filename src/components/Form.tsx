/** Small, accessible form controls in the glass style. */
import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";

export const inputCls =
  "w-full rounded-xl border border-line bg-surface-strong px-3 py-2 text-sm text-fg outline-none placeholder:text-faint focus:border-cyan";

export function Field({ label, help, children, className = "" }: { label: string; help?: ReactNode; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-muted">{label}</label>
      {children(id)}
      {help && <p className="mt-1 text-xs text-faint">{help}</p>}
    </div>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.type === "number" ? "tnum" : ""} ${props.className ?? ""}`} />;
}

export function Select({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputCls} ${props.className ?? ""}`}>{children}</select>;
}

type Variant = "primary" | "ghost" | "danger" | "money";
const variants: Record<Variant, string> = {
  primary: "bg-cyan/90 text-[#04121a] hover:bg-cyan font-semibold",
  money: "bg-amber/90 text-[#1a1204] hover:bg-amber font-semibold",
  ghost: "border border-line bg-surface hover:bg-surface-strong text-fg",
  danger: "border border-rose/40 bg-rose/10 text-rose hover:bg-rose/20",
};

export function Button({ variant = "ghost", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`}
    />
  );
}

/** Loading placeholder block. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-strong ${className}`} aria-hidden />;
}
