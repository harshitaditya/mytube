"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Ban,
  Bookmark,
  Download,
  Flame,
  Globe,
  History,
  Home,
  Play,
  Radio,
  Share,
  Tv,
  X
} from "lucide-react";
import { MOBILE_DRAWER_EVENT } from "@/components/Navbar";
import { PWA_STATE_EVENT, PWA_TRIGGER_EVENT } from "@/components/PwaManager";
import { useLibraryState } from "@/hooks/useLibraryState";

export function SidebarRail() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { sidebarCollapsed } = useLibraryState();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [canInstallPwa, setCanInstallPwa] = useState(false);
  const [isIosInstallable, setIsIosInstallable] = useState(false);
  const [showIosTip, setShowIosTip] = useState(false);

  useEffect(() => {
    const toggle = () => setMobileOpen((prev) => !prev);
    window.addEventListener(MOBILE_DRAWER_EVENT, toggle);
    return () => window.removeEventListener(MOBILE_DRAWER_EVENT, toggle);
  }, []);

  useEffect(() => {
    const syncPwa = () => {
      setCanInstallPwa(Boolean(window.__mytubeInstallPrompt));
      setIsIosInstallable(Boolean(window.__mytubeIsIosInstallable));
    };
    syncPwa();
    window.addEventListener(PWA_STATE_EVENT, syncPwa);
    return () => window.removeEventListener(PWA_STATE_EVENT, syncPwa);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, searchParams]);

  const homeTab = searchParams.get("tab") || "for_you";
  const libraryTab = searchParams.get("tab") || "watch_later";
  const isLiveSearch = pathname === "/search" && searchParams.get("live") === "1";

  const primaryLinks = [
    {
      href: "/?tab=for_you",
      label: "Home (For You)",
      shortLabel: "Home",
      icon: Home,
      active: pathname === "/" && homeTab === "for_you"
    },
    {
      href: "/?tab=trending",
      label: "Trending",
      shortLabel: "Trending",
      icon: Flame,
      active: pathname === "/" && homeTab === "trending"
    },
    {
      href: "/?tab=world",
      label: "World Trending",
      shortLabel: "World",
      icon: Globe,
      active: pathname === "/" && homeTab === "world"
    },
    {
      href: "/?tab=following",
      label: "Subscriptions",
      shortLabel: "Subs",
      icon: Tv,
      active: pathname === "/" && homeTab === "following"
    },
    {
      href: "/search?q=live+news+music&live=1",
      label: "Live Streams",
      shortLabel: "Live",
      icon: Radio,
      active: isLiveSearch
    }
  ];

  const libraryLinks = [
    {
      href: "/library?tab=history",
      label: "History",
      shortLabel: "History",
      icon: History,
      active: pathname === "/library" && libraryTab === "history"
    },
    {
      href: "/library?tab=watch_later",
      label: "Watch Later",
      shortLabel: "Saved",
      icon: Bookmark,
      active: pathname === "/library" && libraryTab === "watch_later"
    },
    {
      href: "/library?tab=blocked",
      label: "Blocked Channels",
      shortLabel: "Blocked",
      icon: Ban,
      active: pathname === "/library" && libraryTab === "blocked"
    }
  ];

  return (
    <>
      {/* Desktop Collapsible Rail */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-border bg-canvas px-2 py-3 transition-all md:flex ${
          sidebarCollapsed ? "w-[72px]" : "w-[232px]"
        }`}
      >
        <nav className="space-y-1">
          {primaryLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                title={item.label}
                className={`flex items-center rounded-xl px-3 py-2.5 text-xs font-medium transition active:scale-[0.98] ${
                  sidebarCollapsed ? "flex-col justify-center gap-1 text-[10px]" : "gap-4"
                } ${
                  item.active
                    ? "bg-elevated text-white"
                    : "text-ink hover:bg-elevated/70"
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate">{sidebarCollapsed ? item.shortLabel : item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="my-3 border-t border-border" />

        {!sidebarCollapsed && (
          <p className="px-3 pb-1.5 text-xs font-semibold text-ink">You</p>
        )}

        <nav className="space-y-1">
          {libraryLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                title={item.label}
                className={`flex items-center rounded-xl px-3 py-2.5 text-xs font-medium transition active:scale-[0.98] ${
                  sidebarCollapsed ? "flex-col justify-center gap-1 text-[10px]" : "gap-4"
                } ${
                  item.active
                    ? "bg-elevated text-white"
                    : "text-ink hover:bg-elevated/70"
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="truncate">{sidebarCollapsed ? item.shortLabel : item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
          />
          <aside className="relative z-10 flex h-full w-64 max-w-[80vw] flex-col border-r border-border bg-canvas p-4 overflow-y-auto">
            <div className="mb-4 flex items-center justify-between">
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-1.5 text-ink"
              >
                <span className="inline-flex h-6 w-8 items-center justify-center rounded-md bg-accent text-white">
                  <Play className="h-3.5 w-3.5 fill-current" />
                </span>
                <span className="text-base font-bold text-white">MyTube</span>
              </Link>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-full p-1.5 text-muted hover:bg-elevated hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="space-y-1">
              {primaryLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3.5 rounded-xl px-3 py-2.5 text-sm font-medium transition active:scale-[0.98] ${
                      item.active ? "bg-elevated text-white" : "text-ink hover:bg-elevated/70"
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="my-3 border-t border-border" />
            <p className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
              You
            </p>
            <nav className="space-y-1">
              {libraryLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-3.5 rounded-xl px-3 py-2.5 text-sm font-medium transition active:scale-[0.98] ${
                      item.active ? "bg-elevated text-white" : "text-ink hover:bg-elevated/70"
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            {(canInstallPwa || isIosInstallable) && (
              <div className="mt-auto pt-4 border-t border-border space-y-2">
                {canInstallPwa ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      window.dispatchEvent(new Event(PWA_TRIGGER_EVENT));
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-xs font-semibold text-white transition active:scale-[0.98]"
                  >
                    <Download className="h-4 w-4" />
                    <span>Install MyTube App</span>
                  </button>
                ) : (
                  <div className="rounded-xl border border-border bg-surface p-2.5 text-[11px] text-muted">
                    <button
                      type="button"
                      onClick={() => setShowIosTip((prev) => !prev)}
                      className="flex w-full items-center gap-2 font-semibold text-ink"
                    >
                      <Share className="h-3.5 w-3.5 text-accent" />
                      <span>Install on iPhone / iPad</span>
                    </button>
                    {showIosTip && (
                      <p className="mt-1.5 leading-relaxed">
                        Tap <strong>Share</strong> in Safari and choose{" "}
                        <strong>Add to Home Screen</strong>.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-border bg-canvas/95 pt-1.5 pb-[calc(0.4rem+env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        {[primaryLinks[0], primaryLinks[1], primaryLinks[2], primaryLinks[3], libraryLinks[1]].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`flex min-w-[52px] flex-col items-center gap-0.5 px-1.5 py-1 text-[10px] font-medium transition active:scale-95 ${
                item.active ? "text-white" : "text-muted"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
