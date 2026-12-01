import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke, isTauri } from "@tauri-apps/api/core";
import "@fontsource-variable/inter";
import "./styles.css";
import "./i18n";
import { App } from "./app/App";
import { isMiniWindow } from "./app/native";
import { MiniApp } from "./features/mini/MiniApp";

// When the native window effect (Mica/Acrylic) is active, let it show through the page.
if (isTauri()) {
  invoke<boolean>("window_effect_active")
    .then((on) => on && document.documentElement.classList.add("native-vibrancy"))
    .catch(() => undefined);
}

// Stop decorative animation while the window isn't in front: a tracker spends most of its
// life in the background, and the drift is the main GPU cost.
const syncActive = () => document.documentElement.classList.toggle("inactive", document.hidden || !document.hasFocus());
window.addEventListener("focus", syncActive);
window.addEventListener("blur", syncActive);
document.addEventListener("visibilitychange", syncActive);
syncActive();

const queryClient = new QueryClient();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      {isMiniWindow() ? <MiniApp /> : <App />}
    </QueryClientProvider>
  </React.StrictMode>,
);
