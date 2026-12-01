import { isTauri } from "@tauri-apps/api/core";
import { ExternalLink as Icon } from "lucide-react";
import type { ReactNode } from "react";

/** Opens a URL in the user's default browser (Tauri opener plugin, or a new tab in dev). */
export function ExternalLink({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1 text-cyan hover:underline ${className}`}
      onClick={async (e) => {
        if (!isTauri()) return;
        e.preventDefault();
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(href);
      }}
    >
      {children} <Icon size={12} aria-hidden />
    </a>
  );
}
