import { BarChart3, History, LayoutDashboard, Plug, ReceiptText, Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useApp, type Route } from "./store";

const items: { route: Route; icon: typeof Plug }[] = [
  { route: "dashboard", icon: LayoutDashboard },
  { route: "devices", icon: Plug },
  { route: "history", icon: History },
  { route: "insights", icon: BarChart3 },
  { route: "bill", icon: ReceiptText },
  { route: "settings", icon: Settings },
];

export function Sidebar() {
  const { t } = useTranslation();
  const { route, navigate } = useApp();
  return (
    <nav aria-label="Main" className="flex w-56 shrink-0 flex-col gap-1 px-3 py-2">
      {items.map(({ route: r, icon: Icon }) => {
        const active = r === route;
        return (
          <button
            key={r}
            onClick={() => navigate(r)}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors ${
              active ? "glass !rounded-xl font-semibold text-fg" : "text-muted hover:bg-surface hover:text-fg"
            }`}
          >
            <Icon size={18} className={active ? "text-cyan" : ""} aria-hidden />
            {t(`nav.${r}`)}
          </button>
        );
      })}
    </nav>
  );
}
