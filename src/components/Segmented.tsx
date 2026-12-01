interface Props<T extends string> {
  value: NoInfer<T>;
  options: { value: T; label: string }[];
  onChange(v: NoInfer<T>): void;
  label: string;
}

/** Segmented control implemented as a radio group. */
export function Segmented<T extends string>({ value, options, onChange, label }: Props<T>) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl border border-line bg-surface p-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${value === o.value ? "bg-surface-strong font-semibold text-fg shadow" : "text-muted hover:text-fg"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
