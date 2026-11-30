"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Bookmark,
  Flame,
  History,
  Radio,
  Settings,
  Sparkles,
  Star
} from "lucide-react";
import { useLibraryState } from "@/hooks/useLibraryState";

export function SidebarRail() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { sidebarCollapsed, interests, followed, unslop } = useLibraryState();

  const homeTab = searchParams.get("tab") || "for_you";
  const libraryTab = searchParams.get("tab") || "watch_later";
  const isLiveSearch = pathname === "/search" && searchParams.get("live") === "1";

  const primaryLinks = [
    {
      href: "/?tab=for_you",
      label: "For You",
      icon: Sparkles,
      active: pathname === "/" && homeTab === "for_you"
    },
    {
      href: "/?tab=following",
      label: "Following",
      icon: Star,
      active: pathname === "/" && homeTab === "following"
    },
    {
      href: "/?tab=trending",
      label: "Trending",
      icon: Flame,
      active: pathname === "/" && homeTab === "trending"
    },
    {
      href: "/search?q=live+news+music&live=1",
      label: "Live",
      icon: Radio,
      active: isLiveSearch
    }
  ];

  const libraryLinks = [
    {
      href: "/library?tab=watch_later",
      label: "Watch Later",
      icon: Bookmark,
      active: pathname === "/library" && libraryTab === "watch_later"
    },
    {
      href: "/library?tab=history",
      label: "History",
      icon: History,
      active: pathname === "/library" && libraryTab === "history"
    },
    {
      href: "/library?tab=settings",
      label: "API Settings",
      icon: Settings,
      active: pathname === "/library" && libraryTab === "settings"
    }
  ];

  return (
    <>
      {/* Desktop Collapsible Rail */}
      <aside
        className={`hidden shrink-0 flex-col justify-between border-r border-border bg-surface/60 p-3 transition-all md:flex ${
          sidebarCollapsed ? "w-[68px]" : "w-[208px]"
        }`}
      >
        <div className="space-y-4">
          <nav className="space-y-1">
            {primaryLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  title={item.label}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition ${
                    item.active
                      ? "bg-elevated text-ink"
                      : "text-muted hover:bg-elevated/60 hover:text-ink"
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${item.active ? "text-accent" : ""}`} />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </nav>

          <div className="border-t border-border pt-3">
            <nav className="space-y-1">
              {libraryLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    href={item.href}
                    title={item.label}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition ${
                      item.active
                        ? "bg-elevated text-ink"
                        : "text-muted hover:bg-elevated/60 hover:text-ink"
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${item.active ? "text-accent" : ""}`} />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>

        {!sidebarCollapsed && (
          <div className="rounded-lg border border-border bg-canvas p-3 text-xs">
            <p className="font-medium text-ink">
              {unslop.pauseHistory ? "History Paused" : "Personal Taste On"}
            </p>
            <p className="mt-0.5 text-muted">
              {interests.length} topics • {followed.length} followed
            </p>
          </div>
        )}
      </aside>

      {/* Mobile Compact Bottom Nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-border bg-surface/95 py-2 backdrop-blur md:hidden">
        {[...primaryLinks.slice(0, 3), libraryLinks[0], libraryLinks[1]].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-medium ${
                item.active ? "text-ink" : "text-muted"
              }`}
            >
              <Icon className={`h-4 w-4 ${item.active ? "text-accent" : ""}`} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
