/** "Update available" bar: shows release notes and installs only when the user clicks. */
import { AnimatePresence, motion } from "framer-motion";
import { Download, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Form";
import { Dialog } from "@/components/Dialog";
import { useUpdates } from "./services";

export function UpdateBanner() {
  const { available, dismissed, installing, progress, install, dismiss } = useUpdates();
  const [notes, setNotes] = useState(false);
  const show = !!available && !dismissed;

  return (
    <>
      <AnimatePresence>
        {show && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            role="status" className="mx-4 mb-2 overflow-hidden">
            <div className="glass flex flex-wrap items-center gap-3 !rounded-2xl px-4 py-2.5 text-sm">
              <Download size={16} className="text-cyan" aria-hidden />
              <span className="flex-1">
                <strong>Viduli {available!.version}</strong> is available.
                {installing && progress !== null && <span className="tnum text-muted"> Downloading… {Math.round(progress * 100)}%</span>}
              </span>
              <Button onClick={() => setNotes(true)} disabled={installing}>What's new</Button>
              <Button variant="primary" onClick={() => void install()} disabled={installing}>{installing ? "Installing…" : "Install and restart"}</Button>
              {!installing && <button onClick={dismiss} aria-label="Later" className="rounded-lg p-1 text-muted hover:text-fg"><X size={16} /></button>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {notes && available && (
        <Dialog open title={`What's new in ${available.version}`} onClose={() => setNotes(false)}
          footer={<><Button onClick={() => setNotes(false)}>Close</Button><Button variant="primary" onClick={() => { setNotes(false); void install(); }}>Install and restart</Button></>}>
          <pre className="font-sans text-sm whitespace-pre-wrap">{available.notes || "No release notes."}</pre>
          <p className="mt-3 text-xs text-muted">Your data stays where it is. Running timers keep their start time and carry on after the restart.</p>
        </Dialog>
      )}
    </>
  );
}
