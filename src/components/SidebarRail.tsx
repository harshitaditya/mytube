"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Ban,
  Bookmark,
  Flame,
  Globe,
  History,
  Home,
  Radio,
  Tv
} from "lucide-react";
import { useLibraryState } from "@/hooks/useLibraryState";

export function SidebarRail() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { sidebarCollapsed } = useLibraryState();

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
                className={`flex items-center rounded-xl px-3 py-2.5 text-xs font-medium transition ${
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
                className={`flex items-center rounded-xl px-3 py-2.5 text-xs font-medium transition ${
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

      {/* Mobile Bottom Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-border bg-canvas/95 py-2 backdrop-blur md:hidden">
        {[primaryLinks[0], primaryLinks[1], primaryLinks[2], primaryLinks[3], libraryLinks[1]].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-medium ${
                item.active ? "text-white" : "text-muted"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
