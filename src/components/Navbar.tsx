"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Globe,
  History,
  Menu,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  X
} from "lucide-react";
import { useLibraryState } from "@/hooks/useLibraryState";
import { COUNTRIES, getCountryOption, getIndiaStateOption, isIndiaRegion } from "@/lib/regions";
import { recordSearchQuery, saveRegionPreference } from "@/lib/storage";
import type { UnslopSettings } from "@/types/youtube";

interface SuggestionItem {
  id: string;
  label: string;
  kind: "channel" | "recent" | "suggest" | "prompt";
  href?: string;
}

export function Navbar() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const {
    region,
    unslop,
    followed,
    interests,
    searchHistory,
    handleRemoveSearchQuery,
    handleToggleSidebar,
    handleToggleUnslopSetting
  } = useLibraryState();

  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [liveSuggestions, setLiveSuggestions] = useState<string[]>([]);
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuOpen, setMenuOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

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
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setSearchFocused(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setLiveSuggestions([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/youtube/suggest?q=${encodeURIComponent(trimmed)}&country=${encodeURIComponent(region.country)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: string[] };
        setLiveSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
      } catch {
        // Ignore abort or network issues for autocomplete
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, region.country]);

  const suggestions = useMemo<SuggestionItem[]>(() => {
    const trimmed = query.trim().toLowerCase();
    const countryName = getCountryOption(region.country).name;
    const stateOpt = isIndiaRegion(region.country)
      ? getIndiaStateOption(region.indiaState)
      : null;
    const regionPlace =
      stateOpt && stateOpt.code !== "ALL" ? stateOpt.name : countryName;

    if (!trimmed) {
      const items: SuggestionItem[] = searchHistory.slice(0, 5).map((q) => ({
        id: `recent:${q}`,
        label: q,
        kind: "recent"
      }));

      const quickTopics = [
        ...interests.slice(0, 3).map((t) => `${t} ${regionPlace}`),
        `${regionPlace} live news`,
        `${regionPlace} trending music`
      ];
      const seen = new Set(items.map((i) => i.label.toLowerCase()));
      for (const prompt of quickTopics) {
        if (!seen.has(prompt.toLowerCase()) && items.length < 8) {
          seen.add(prompt.toLowerCase());
          items.push({ id: `prompt:${prompt}`, label: prompt, kind: "prompt" });
        }
      }
      return items;
    }

    const items: SuggestionItem[] = [];
    const seenLabels = new Set<string>();

    for (const ch of followed) {
      if (ch.title.toLowerCase().includes(trimmed) && items.length < 2) {
        items.push({
          id: `channel:${ch.id}`,
          label: ch.title,
          kind: "channel",
          href: `/channel/${ch.id}`
        });
      }
    }

    for (const r of searchHistory) {
      if (r.toLowerCase().includes(trimmed) && !seenLabels.has(r.toLowerCase())) {
        seenLabels.add(r.toLowerCase());
        items.push({ id: `recent:${r}`, label: r, kind: "recent" });
      }
    }

    for (const s of liveSuggestions) {
      if (!seenLabels.has(s.toLowerCase())) {
        seenLabels.add(s.toLowerCase());
        items.push({ id: `suggest:${s}`, label: s, kind: "suggest" });
      }
    }

    return items.slice(0, 9);
  }, [query, region.country, region.indiaState, searchHistory, interests, followed, liveSuggestions]);

  const executeSearch = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    recordSearchQuery(trimmed);
    setQuery(trimmed);
    setSearchFocused(false);
    setActiveIndex(-1);
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const handleSelectItem = (item: SuggestionItem) => {
    setSearchFocused(false);
    setActiveIndex(-1);
    if (item.kind === "channel" && item.href) {
      router.push(item.href);
      return;
    }
    executeSearch(item.label);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!searchFocused || suggestions.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === "Escape") {
      setSearchFocused(false);
      setActiveIndex(-1);
    } else if (e.key === "Enter" && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      handleSelectItem(suggestions[activeIndex]);
    }
  };

  const handleCountryChange = (nextCountry: string) => {
    saveRegionPreference({
      country: nextCountry,
      indiaState: isIndiaRegion(nextCountry) ? region.indiaState : "ALL"
    });
  };

  const unslopFlags: Array<{ key: keyof UnslopSettings; label: string }> = [
    { key: "hideShorts", label: "Hide Shorts (<= 65s)" },
    { key: "hideClickbait", label: "Hide clickbait / slop titles" },
    { key: "hideRegionBlocked", label: "Hide country-blocked videos" },
    { key: "focusMode", label: "Focus watch mode (no sidebar)" },
    { key: "pauseHistory", label: "Pause watch history" }
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleSidebar}
            aria-label="Toggle sidebar"
            className="hidden h-9 w-9 items-center justify-center rounded-lg border border-border bg-canvas text-muted transition hover:bg-elevated hover:text-ink md:inline-flex"
          >
            <Menu className="h-4 w-4" />
          </button>

          <Link
            href="/"
            className="flex items-center gap-2 text-base font-semibold tracking-tight text-ink hover:text-white"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-accent text-xs font-bold text-white shadow-sm">
              MT
            </span>
            <span>MyTube</span>
          </Link>
        </div>

        <div ref={searchRef} className="relative order-3 w-full sm:order-2 sm:mx-auto sm:flex-1 sm:max-w-xl">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeSearch(query);
            }}
            className="relative flex w-full items-center"
          >
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-muted" />
            <input
              type="text"
              value={query}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchFocused(true);
                setActiveIndex(-1);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Search videos, channels, live streams..."
              className="h-10 w-full rounded-full border border-border bg-canvas pl-10 pr-24 text-sm text-ink placeholder:text-muted focus:border-ink/40 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery("");
                  setLiveSuggestions([]);
                  setSearchFocused(true);
                }}
                className="absolute right-16 rounded-full p-1 text-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="submit"
              className="absolute right-1.5 h-7 rounded-full bg-elevated px-3.5 text-xs font-medium text-ink transition hover:bg-border"
            >
              Search
            </button>
          </form>

          {searchFocused && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 z-50 mt-2 overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
              <div className="p-1.5">
                {suggestions.map((item, idx) => {
                  const highlighted = idx === activeIndex;
                  return (
                    <div
                      key={item.id}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectItem(item);
                      }}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs transition ${
                        highlighted ? "bg-elevated text-white" : "text-ink hover:bg-elevated"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        {item.kind === "channel" ? (
                          <Star className="h-3.5 w-3.5 shrink-0 text-accent" />
                        ) : item.kind === "recent" ? (
                          <History className="h-3.5 w-3.5 shrink-0 text-muted" />
                        ) : item.kind === "prompt" ? (
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
                        ) : (
                          <Search className="h-3.5 w-3.5 shrink-0 text-muted" />
                        )}
                        <span className="truncate">{item.label}</span>
                      </span>

                      {item.kind === "channel" && (
                        <span className="shrink-0 text-[11px] text-muted">Followed</span>
                      )}
                      {item.kind === "recent" && (
                        <button
                          type="button"
                          aria-label={`Remove ${item.label}`}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleRemoveSearchQuery(item.label);
                          }}
                          className="shrink-0 rounded p-1 text-muted hover:text-ink"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="order-2 ml-auto flex items-center gap-2 sm:order-3">
          <label className="flex h-9 items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 text-xs text-muted">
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

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-canvas px-3 text-xs font-medium text-ink transition hover:bg-elevated"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
              <span>Unslop</span>
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-border bg-surface p-3 shadow-2xl">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                  Anti-Slop &amp; Privacy
                </p>
                <div className="space-y-1.5 text-xs">
                  {unslopFlags.map((flag) => (
                    <label
                      key={flag.key}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg p-1.5 hover:bg-elevated"
                    >
                      <span>{flag.label}</span>
                      <input
                        type="checkbox"
                        checked={unslop[flag.key]}
                        onChange={() => handleToggleUnslopSetting(flag.key)}
                        className="accent-accent"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
