"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bookmark, Globe, MapPin, Search, SlidersHorizontal } from "lucide-react";
import { COUNTRIES, INDIA_STATES, isIndiaRegion } from "@/lib/regions";
import {
  getRegionPreference,
  getUnslopSettings,
  saveRegionPreference,
  saveUnslopSettings,
  STORAGE_EVENT
} from "@/lib/storage";
import { DEFAULT_UNSLOP_SETTINGS } from "@/lib/unslop";
import type { RegionPreference, UnslopSettings } from "@/types/youtube";

export function Navbar() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [region, setRegion] = useState<RegionPreference>({ country: "IN", indiaState: "ALL" });
  const [unslop, setUnslop] = useState<UnslopSettings>(DEFAULT_UNSLOP_SETTINGS);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sync = () => {
      setRegion(getRegionPreference());
      setUnslop(getUnslopSettings());
    };
    sync();
    window.addEventListener(STORAGE_EVENT, sync);
    return () => window.removeEventListener(STORAGE_EVENT, sync);
  }, []);

  useEffect(() => {
    const paramQ = searchParams.get("q");
    if (paramQ !== null) {
      setQuery(paramQ);
    } else if (pathname === "/") {
      setQuery("");
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleCountryChange = (nextCountry: string) => {
    const updated = saveRegionPreference({
      country: nextCountry,
      indiaState: isIndiaRegion(nextCountry) ? region.indiaState : "ALL"
    });
    setRegion(updated);
  };

  const handleStateChange = (nextState: string) => {
    if (!isIndiaRegion(region.country)) return;
    const updated = saveRegionPreference({
      country: "IN",
      indiaState: nextState
    });
    setRegion(updated);
  };

  const toggleSetting = (key: keyof UnslopSettings) => {
    const next = { ...unslop, [key]: !unslop[key] };
    setUnslop(next);
    saveUnslopSettings(next);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const showIndiaStates = isIndiaRegion(region.country);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2 text-base font-semibold tracking-tight text-ink hover:text-white"
        >
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-accent text-xs font-bold text-white">
            MT
          </span>
          <span>MyTube</span>
        </Link>

        <form onSubmit={handleSearchSubmit} className="order-3 flex w-full flex-1 sm:order-2 sm:w-auto sm:max-w-xl">
          <div className="relative flex w-full items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search videos, channels, live streams..."
              className="h-9 w-full rounded-md border border-border bg-canvas pl-9 pr-20 text-sm text-ink placeholder:text-muted focus:border-ink/50 focus:outline-none"
            />
            <button
              type="submit"
              className="absolute right-1 h-7 rounded bg-elevated px-3 text-xs font-medium text-ink transition hover:bg-border"
            >
              Search
            </button>
          </div>
        </form>

        <div className="order-2 ml-auto flex flex-wrap items-center gap-2 sm:order-3">
          <label className="flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs text-muted">
            <Globe className="h-3.5 w-3.5 text-muted" />
            <span className="sr-only">Country</span>
            <select
              aria-label="Country"
              value={region.country}
              onChange={(e) => handleCountryChange(e.target.value)}
              className="bg-transparent text-xs font-medium text-ink focus:outline-none"
            >
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-surface text-ink">
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </label>

          {showIndiaStates && (
            <label className="flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 py-1.5 text-xs text-muted">
              <MapPin className="h-3.5 w-3.5 text-accent" />
              <span className="sr-only">India State</span>
              <select
                aria-label="India State"
                value={region.indiaState}
                onChange={(e) => handleStateChange(e.target.value)}
                className="bg-transparent text-xs font-medium text-ink focus:outline-none"
              >
                {INDIA_STATES.map((s) => (
                  <option key={s.code} value={s.code} className="bg-surface text-ink">
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 text-xs font-medium text-ink transition hover:bg-elevated"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Unslop</span>
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-lg border border-border bg-surface p-3 shadow-xl">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                  Anti-Slop &amp; Focus
                </p>
                <div className="space-y-2 text-xs">
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded p-1.5 hover:bg-elevated">
                    <span>Hide Shorts (&le; 65s)</span>
                    <input
                      type="checkbox"
                      checked={unslop.hideShorts}
                      onChange={() => toggleSetting("hideShorts")}
                      className="accent-accent"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded p-1.5 hover:bg-elevated">
                    <span>Hide clickbait / slop titles</span>
                    <input
                      type="checkbox"
                      checked={unslop.hideClickbait}
                      onChange={() => toggleSetting("hideClickbait")}
                      className="accent-accent"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded p-1.5 hover:bg-elevated">
                    <span>Hide country-blocked videos</span>
                    <input
                      type="checkbox"
                      checked={unslop.hideRegionBlocked}
                      onChange={() => toggleSetting("hideRegionBlocked")}
                      className="accent-accent"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded p-1.5 hover:bg-elevated">
                    <span>Focus watch mode (no sidebar)</span>
                    <input
                      type="checkbox"
                      checked={unslop.focusMode}
                      onChange={() => toggleSetting("focusMode")}
                      className="accent-accent"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          <Link
            href="/library"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 text-xs font-medium text-ink transition hover:bg-elevated"
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Library</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
