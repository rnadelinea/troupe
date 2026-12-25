"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Download } from "@/components/icons";
import { More } from "./More";

type InstallEvent = Event & { prompt: () => Promise<unknown> };
type InstallAction = "ios" | (() => Promise<void>) | null;
const InstallContext = createContext<InstallAction>(null);

export function InstallProvider({ children }: { children: ReactNode }) {
  const [action, setAction] = useState<InstallAction>(null);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");
      navigator.serviceWorker.register(`${base}/sw.js`).catch(error => {
        console.warn("Troupe can’t open offline", error);
      });
      // A new version swaps in before you've touched anything, or once you've looked away
      let touched = false;
      window.addEventListener("pointerdown", () => { touched = true; }, { once: true, capture: true });
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (!touched) return location.reload();
          document.addEventListener("visibilitychange", () => {
            // Never while something is half written
            if (document.hidden && !document.querySelector("dialog[open]")) location.reload();
          });
        }, { once: true });
      }
    }

    const standalone = matchMedia("(display-mode: standalone)");
    if (standalone.matches || (navigator as Navigator & { standalone?: boolean }).standalone) return;
    if (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
      setAction("ios");
    }

    function available(event: Event) {
      event.preventDefault();
      setAction(() => async () => {
        setAction(null);
        try {
          await (event as InstallEvent).prompt();
        } catch (error) {
          console.warn("Install prompt unavailable", error);
        }
      });
    }
    const installed = () => setAction(null);
    window.addEventListener("beforeinstallprompt", available);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", available);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);

  return <InstallContext.Provider value={action}>{children}</InstallContext.Provider>;
}

export function InstallApp() {
  const action = useContext(InstallContext);
  if (!action) return null;
  if (action === "ios") {
    return (
      <More label="Install Troupe">
        <p className="text-sm text-muted">
          In Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if shown and tap Add.
        </p>
      </More>
    );
  }
  return (
    <button type="button" className="sheet-row text-accent" onClick={action}>
      <Download width={18} height={18} aria-hidden="true" /> Install Troupe
    </button>
  );
}
