import { AnimatePresence, motion } from "framer-motion";
import { useEffect } from "react";
import { Aurora } from "@/components/Aurora";
import { Toaster } from "@/components/Toaster";
import { BillScreen } from "@/features/bill/BillScreen";
import { DashboardScreen } from "@/features/dashboard/DashboardScreen";
import { DevicesScreen } from "@/features/devices/DevicesScreen";
import { HistoryScreen } from "@/features/history/HistoryScreen";
import { InsightsScreen } from "@/features/insights/InsightsScreen";
import { Onboarding } from "@/features/onboarding/Onboarding";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { useScheduleRunner } from "./data";
import { Notifier, TrayUpdater, useLiveSamples, usePcMonitor } from "./live";
import { Sidebar } from "./Sidebar";
import { TitleBar } from "./TitleBar";
import { useApp } from "./store";
import { useBackgroundChecks } from "./services";
import { useTariffs } from "./tariffs";
import { UpdateBanner } from "./UpdateBanner";

export function App() {
  const { route, ready, init } = useApp();
  const onboarded = useApp((s) => s.settings.onboarded);
  useEffect(() => { void useTariffs.getState().init().then(init); }, [init]);
  useBackgroundChecks(ready);
  useScheduleRunner();
  useLiveSamples();
  usePcMonitor();

  return (
    <div className="flex h-full flex-col">
      <Aurora />
      <TitleBar />
      <UpdateBanner />
      {ready && !onboarded ? (
        <main className="min-h-0 flex-1 overflow-y-auto px-6 pb-8"><Onboarding /></main>
      ) : (
        <div className="flex min-h-0 flex-1">
          <Sidebar />
          <main className="min-w-0 flex-1 overflow-y-auto px-4 pb-8 pr-6">
            {ready && (
              <AnimatePresence mode="wait">
                <motion.div key={route} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }}>
                  {route === "dashboard" && <DashboardScreen />}
                  {route === "devices" && <DevicesScreen />}
                  {route === "history" && <HistoryScreen />}
                  {route === "insights" && <InsightsScreen />}
                  {route === "bill" && <BillScreen />}
                  {route === "settings" && <SettingsScreen />}
                </motion.div>
              </AnimatePresence>
            )}
          </main>
        </div>
      )}
      <Toaster />
      {ready && <><TrayUpdater /><Notifier /></>}
    </div>
  );
}
