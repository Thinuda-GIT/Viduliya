interface Props {
  checked: boolean;
  onChange(v: boolean): void;
  label: string;
  help?: string;
  id: string;
}

/** Accessible switch (role="switch"), keyboard operable. */
export function Toggle({ checked, onChange, label, help, id }: Props) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-fg">{label}</label>
        {help && <p className="mt-0.5 text-xs text-muted">{help}</p>}
      </div>
      <button
        id={id}
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full border border-line transition-colors ${checked ? "bg-cyan/70" : "bg-surface-strong"}`}
      >
        <span
          className={`absolute left-0 top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[22px]" : "translate-x-[3px]"}`}
        />
        <span className="sr-only">{checked ? "On" : "Off"}</span>
      </button>
    </div>
  );
}
