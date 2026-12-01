"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";

export const PWA_STATE_EVENT = "mytube:pwa-install-state";
export const PWA_TRIGGER_EVENT = "mytube:trigger-pwa-install";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface Window {
    __mytubeInstallPrompt?: BeforeInstallPromptEvent | null;
    __mytubeIsStandalone?: boolean;
    __mytubeIsIos?: boolean;
  }
}

export function PwaManager() {
  const [guideOpen, setGuideOpen] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore service worker registration errors in unsupported contexts
      });
    }

    const ua = window.navigator.userAgent || "";
    const iosDevice = /iphone|ipad|ipod/i.test(ua);
    window.__mytubeIsIos = iosDevice;
    setIsIos(iosDevice);

    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    const computeStandalone = () => {
      const standalone =
        Boolean(mediaQuery?.matches) ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      window.__mytubeIsStandalone = standalone;
      return standalone;
    };

    const emitState = () => {
      computeStandalone();
      window.dispatchEvent(new Event(PWA_STATE_EVENT));
    };

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__mytubeInstallPrompt = e as BeforeInstallPromptEvent;
      emitState();
    };

    const handleInstalled = () => {
      window.__mytubeInstallPrompt = null;
      window.__mytubeIsStandalone = true;
      setGuideOpen(false);
      emitState();
    };

    const handleTrigger = async () => {
      if (computeStandalone()) return;
      const deferred = window.__mytubeInstallPrompt;
      if (deferred) {
        try {
          await deferred.prompt();
          const choice = await deferred.userChoice;
          window.__mytubeInstallPrompt = null;
          if (choice?.outcome === "accepted") {
            window.__mytubeIsStandalone = true;
          }
          emitState();
          return;
        } catch {
          window.__mytubeInstallPrompt = null;
        }
      }
      setGuideOpen(true);
    };

    mediaQuery?.addEventListener?.("change", emitState);
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    window.addEventListener(PWA_TRIGGER_EVENT, handleTrigger);
    emitState();

    return () => {
      mediaQuery?.removeEventListener?.("change", emitState);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
      window.removeEventListener(PWA_TRIGGER_EVENT, handleTrigger);
    };
  }, []);

  if (!guideOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 backdrop-blur-xs sm:items-center">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-menu p-5 text-xs text-ink shadow-2xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isIos ? (
              <Share className="h-4 w-4 text-accent" />
            ) : (
              <Download className="h-4 w-4 text-accent" />
            )}
            <h3 className="text-sm font-semibold text-white">Install MyTube App</h3>
          </div>
          <button
            type="button"
            aria-label="Close install instructions"
            onClick={() => setGuideOpen(false)}
            className="rounded-full p-1 text-muted hover:bg-elevated hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isIos ? (
          <ol className="list-decimal space-y-1.5 pl-4 text-ink/90 leading-relaxed">
            <li>
              Tap the <strong>Share</strong> button at the bottom of Safari.
            </li>
            <li>
              Scroll down and tap <strong>Add to Home Screen</strong>.
            </li>
            <li>
              Tap <strong>Add</strong> — MyTube opens fullscreen like a native app.
            </li>
          </ol>
        ) : (
          <ol className="list-decimal space-y-1.5 pl-4 text-ink/90 leading-relaxed">
            <li>
              Open your browser menu (<strong>⋮</strong> in Chrome/Edge) or click the install icon
              in the address bar.
            </li>
            <li>
              Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={() => setGuideOpen(false)}
          className="w-full rounded-xl bg-accent py-2 font-semibold text-white hover:opacity-90"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
