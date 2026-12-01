/**
 * Modal dialog on the native <dialog> element: focus trapping, Esc to close and inert
 * background come from the browser.
 */
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

export function Dialog({ open, onClose, title, children, footer, wide }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      aria-labelledby="dialog-title"
      className={`glass m-auto max-h-[88vh] ${wide ? "w-[min(860px,92vw)]" : "w-[min(540px,92vw)]"} overflow-hidden bg-[var(--base)]/80 p-0 text-fg backdrop:bg-black/50 backdrop:backdrop-blur-sm`}
    >
      {open && (
        <div className="flex max-h-[88vh] flex-col">
          <header className="flex items-center justify-between border-b border-line px-6 py-4">
            <h2 id="dialog-title" className="text-lg font-semibold">{title}</h2>
            <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-muted hover:bg-surface-strong hover:text-fg"><X size={18} /></button>
          </header>
          <div className="overflow-y-auto px-6 py-5">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
