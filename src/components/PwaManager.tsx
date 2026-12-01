"use client";

import { useEffect } from "react";

export const PWA_STATE_EVENT = "mytube:pwa-install-state";
export const PWA_TRIGGER_EVENT = "mytube:trigger-pwa-install";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface Window {
    __mytubeInstallPrompt?: BeforeInstallPromptEvent | null;
    __mytubeIsIosInstallable?: boolean;
  }
}

export function PwaManager() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore service worker registration errors in unsupported contexts
      });
    }

    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    const ua = window.navigator.userAgent || "";
    const isIos = /iphone|ipad|ipod/i.test(ua) && !isStandalone;
    window.__mytubeIsIosInstallable = isIos;

    const emitState = () => {
      window.dispatchEvent(new Event(PWA_STATE_EVENT));
    };

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__mytubeInstallPrompt = e as BeforeInstallPromptEvent;
      emitState();
    };

    const handleInstalled = () => {
      window.__mytubeInstallPrompt = null;
      window.__mytubeIsIosInstallable = false;
      emitState();
    };

    const handleTrigger = async () => {
      const deferred = window.__mytubeInstallPrompt;
      if (deferred) {
        try {
          await deferred.prompt();
          await deferred.userChoice;
        } finally {
          window.__mytubeInstallPrompt = null;
          emitState();
        }
      }
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    window.addEventListener(PWA_TRIGGER_EVENT, handleTrigger);
    emitState();

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
      window.removeEventListener(PWA_TRIGGER_EVENT, handleTrigger);
    };
  }, []);

  return null;
}
