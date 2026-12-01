import { isTauri } from "@tauri-apps/api/core";
import { Copy, Minus, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import { APP_NAME } from "./constants";

/**
 * Custom title bar: the whole bar is a drag region (data-tauri-drag-region); the window
 * controls mimic native Windows caption buttons. Hidden controls when not in Tauri.
 */
export function TitleBar() {
  const native = isTauri();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!native) return;
    let un: (() => void) | undefined;
    void (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      setMaximized(await w.isMaximized());
      un = await w.onResized(async () => setMaximized(await w.isMaximized()));
    })();
    return () => un?.();
  }, [native]);

  const win = async () => (await import("@tauri-apps/api/window")).getCurrentWindow();
  const btn = "grid h-full w-12 place-items-center text-muted transition-colors hover:bg-surface-strong hover:text-fg";

  return (
    <div data-tauri-drag-region className="flex h-10 shrink-0 items-center justify-between pl-4 select-none">
      <div data-tauri-drag-region className="pointer-events-none flex items-center gap-2 text-sm font-semibold">
        <img src="/icon.svg" alt="" className="h-5 w-5" />
        <span>{APP_NAME}</span>
      </div>
      {native && (
        <div className="flex h-full">
          <button className={btn} aria-label="Minimize" onClick={async () => (await win()).minimize()}>
            <Minus size={15} />
          </button>
          <button className={btn} aria-label={maximized ? "Restore" : "Maximize"} onClick={async () => (await win()).toggleMaximize()}>
            {maximized ? <Copy size={13} className="-scale-x-100" /> : <Square size={13} />}
          </button>
          <button className={`${btn} hover:!bg-[#c42b1c] hover:!text-white`} aria-label="Close" onClick={async () => (await win()).close()}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
