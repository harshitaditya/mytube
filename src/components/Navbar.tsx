"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Globe,
  History,
  Loader2,
  Menu,
  Mic,
  MicOff,
  Play,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  X
} from "lucide-react";
import { PWA_STATE_EVENT, PWA_TRIGGER_EVENT } from "@/components/PwaManager";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch } from "@/lib/client-api";
import { COUNTRIES, getCountryOption, getIndiaStateOption, isIndiaRegion } from "@/lib/regions";
import { recordSearchQuery, saveRegionPreference } from "@/lib/storage";
import type { UnslopSettings } from "@/types/youtube";

export const MOBILE_DRAWER_EVENT = "mytube:toggle-mobile-drawer";

interface SuggestionItem {
  id: string;
  label: string;
  kind: "channel" | "recent" | "suggest" | "prompt";
  href?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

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
  const [aiMode, setAiMode] = useState(false);
  const [aiDiscovering, setAiDiscovering] = useState(false);
  const [liveSuggestions, setLiveSuggestions] = useState<string[]>([]);
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuOpen, setMenuOpen] = useState(false);

  const [supportsVoice, setSupportsVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const [isStandaloneApp, setIsStandaloneApp] = useState(true);

  const searchRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    const paramQ = searchParams.get("q");
    if (paramQ !== null) {
      setQuery(paramQ);
    } else if (pathname === "/") {
      setQuery("");
    }
  }, [pathname, searchParams]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    setSupportsVoice(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));

    const syncPwa = () => {
      const standalone =
        Boolean(window.__mytubeIsStandalone) ||
        window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      setIsStandaloneApp(standalone);
    };
    syncPwa();
    window.addEventListener(PWA_STATE_EVENT, syncPwa);
    return () => {
      window.removeEventListener(PWA_STATE_EVENT, syncPwa);
      recognitionRef.current?.stop();
    };
  }, []);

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
    if (!trimmed || aiMode) {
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
        // Ignore abort/network errors
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, region.country, aiMode]);

  const suggestions = useMemo<SuggestionItem[]>(() => {
    if (aiMode) return [];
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
  }, [aiMode, query, region.country, region.indiaState, searchHistory, interests, followed, liveSuggestions]);

  const executeSearch = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setSearchFocused(false);
    setActiveIndex(-1);

    if (aiMode) {
      setAiDiscovering(true);
      try {
        const res = await apiFetch<{
          searchQuery: string;
          country?: string;
          duration?: string;
          liveOnly?: boolean;
          reason?: string;
        }>("/api/ai/discover", {
          method: "POST",
          body: JSON.stringify({ prompt: trimmed, country: region.country })
        });
        if (res.country && COUNTRIES.some((c) => c.code === res.country)) {
          saveRegionPreference({
            country: res.country,
            indiaState: isIndiaRegion(res.country) ? region.indiaState : "ALL"
          });
        }
        const params = new URLSearchParams({ q: res.searchQuery });
        if (res.duration && res.duration !== "any") params.set("duration", res.duration);
        if (res.liveOnly) params.set("live", "1");
        if (res.reason) params.set("aiReason", res.reason);
        recordSearchQuery(res.searchQuery);
        router.push(`/search?${params.toString()}`);
      } catch {
        recordSearchQuery(trimmed);
        router.push(`/search?q=${encodeURIComponent(trimmed)}`);
      } finally {
        setAiDiscovering(false);
      }
      return;
    }

    recordSearchQuery(trimmed);
    setQuery(trimmed);
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const handleVoiceSearch = () => {
    if (typeof window === "undefined") return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    try {
      const recognition = new Ctor();
      recognition.lang = region.country === "IN" ? "en-IN" : "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() || "";
        if (transcript) {
          setQuery(transcript);
          executeSearch(transcript);
        }
      };
      recognition.onerror = () => setListening(false);
      recognition.onend = () => setListening(false);

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
    }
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

  const handleMenuClick = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      window.dispatchEvent(new Event(MOBILE_DRAWER_EVENT));
    } else {
      handleToggleSidebar();
    }
  };

  const unslopFlags: Array<{ key: keyof UnslopSettings; label: string }> = [
    { key: "hideShorts", label: "Hide Shorts (<= 65s)" },
    { key: "hideClickbait", label: "Hide clickbait / slop titles" },
    { key: "longFormOnly", label: "Long-Form & Podcasts (20m+)" },
    { key: "hideRegionBlocked", label: "Hide country-blocked videos" },
    { key: "focusMode", label: "Focus watch mode (no sidebar)" },
    { key: "pauseHistory", label: "Pause watch history" }
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-canvas/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6">
        {/* Left: Hamburger + Red Play Badge + MyTube */}
        <div className="flex items-center gap-2 shrink-0 sm:gap-3">
          <button
            type="button"
            onClick={handleMenuClick}
            aria-label="Toggle navigation menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink transition active:scale-95 hover:bg-elevated"
          >
            <Menu className="h-5 w-5" />
          </button>

          <Link href="/" className="flex items-center gap-1.5 text-ink">
            <span className="inline-flex h-6 w-8 items-center justify-center rounded-md bg-accent text-white">
              <Play className="h-3.5 w-3.5 fill-current" />
            </span>
            <span className="text-base font-bold tracking-tight text-white sm:text-lg">MyTube</span>
            <span className="hidden text-[11px] font-medium text-muted sm:inline">
              {region.country}
            </span>
          </Link>
        </div>

        {/* Center: YouTube Split Pill Search Bar + Voice Search + AI Smart Discovery */}
        <div
          ref={searchRef}
          className="relative order-3 flex w-full items-center gap-1.5 sm:gap-2 md:order-2 md:mx-auto md:flex-1 md:max-w-2xl"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeSearch(query);
            }}
            className="flex min-w-0 flex-1 items-center"
          >
            <div className="relative flex min-w-0 flex-1 items-center">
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
                placeholder={
                  listening
                    ? "Listening..."
                    : aiMode
                      ? "Ask AI (e.g. '30m relaxing Japan rail doc')..."
                      : "Search"
                }
                className="h-9 w-full min-w-0 rounded-l-full border border-border bg-[#121212] pl-3.5 pr-8 text-sm text-ink placeholder:text-[#888888] focus:border-[#3ea6ff] focus:outline-none sm:h-10 sm:pl-4 sm:pr-9"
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
                  className="absolute right-2 rounded-full p-1 text-muted hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={aiDiscovering}
              aria-label="Search"
              className="inline-flex h-9 w-11 shrink-0 items-center justify-center rounded-r-full border border-l-0 border-border bg-[#222222] text-ink transition active:scale-95 hover:bg-elevated disabled:opacity-60 sm:h-10 sm:w-14"
            >
              {aiDiscovering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
            </button>
          </form>

          {supportsVoice && (
            <button
              type="button"
              onClick={handleVoiceSearch}
              aria-label={listening ? "Stop voice search" : "Voice search"}
              title={listening ? "Listening... tap to stop" : "Search with your voice"}
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition active:scale-95 sm:h-10 sm:w-10 ${
                listening
                  ? "animate-pulse border-accent bg-accent text-white"
                  : "border-border bg-elevated text-ink hover:bg-[#383838]"
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setAiMode((prev) => !prev);
              setSearchFocused(false);
            }}
            title="Toggle AI Natural-Language Discovery Search"
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition active:scale-95 sm:h-10 sm:px-3.5 ${
              aiMode
                ? "border-accent bg-accent text-white"
                : "border-border bg-elevated text-ink hover:bg-[#383838]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Ask AI</span>
          </button>

          {searchFocused && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-10 z-50 overflow-hidden rounded-xl border border-border bg-menu py-2 shadow-2xl sm:top-11">
              {suggestions.map((item, idx) => {
                const highlighted = idx === activeIndex;
                return (
                  <div
                    key={item.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectItem(item);
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-xs transition sm:px-4 sm:py-2 ${
                      highlighted ? "bg-[#383838] text-white" : "text-ink hover:bg-[#383838]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      {item.kind === "channel" ? (
                        <Star className="h-3.5 w-3.5 shrink-0 text-accent" />
                      ) : item.kind === "recent" ? (
                        <History className="h-3.5 w-3.5 shrink-0 text-muted" />
                      ) : item.kind === "prompt" ? (
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" />
                      ) : (
                        <Search className="h-3.5 w-3.5 shrink-0 text-muted" />
                      )}
                      <span className="truncate font-medium">{item.label}</span>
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
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Install App (hidden when already in standalone App, shown in browser by default) + Country + Unslop */}
        <div className="order-2 flex items-center gap-1.5 sm:gap-2 md:order-3">
          {!isStandaloneApp && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(PWA_TRIGGER_EVENT))}
              title="Download / Install MyTube App"
              aria-label="Install MyTube App"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-accent/40 bg-accent/15 px-2.5 text-xs font-semibold text-white transition active:scale-95 hover:bg-accent/25 sm:px-3"
            >
              <Download className="h-3.5 w-3.5 text-accent" />
              <span className="hidden sm:inline">Download App</span>
            </button>
          )}

          <label className="flex h-9 items-center gap-1 rounded-full border border-border bg-elevated px-2.5 text-xs text-ink sm:gap-1.5 sm:px-3">
            <Globe className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span className="sr-only">Country</span>
            <select
              aria-label="Country"
              value={region.country}
              onChange={(e) => handleCountryChange(e.target.value)}
              className="max-w-[78px] truncate bg-transparent text-xs font-medium text-ink focus:outline-none sm:max-w-none"
            >
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-menu text-ink">
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </label>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Unslop filters"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-elevated px-2.5 text-xs font-medium text-ink transition active:scale-95 hover:bg-[#383838] sm:px-3.5"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Unslop</span>
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-menu p-3 shadow-2xl">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
                  Filters &amp; Privacy
                </p>
                <div className="space-y-1.5 text-xs">
                  {unslopFlags.map((flag) => (
                    <label
                      key={flag.key}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg p-2 hover:bg-elevated"
                    >
                      <span>{flag.label}</span>
                      <input
                        type="checkbox"
                        checked={unslop[flag.key]}
                        onChange={() => handleToggleUnslopSetting(flag.key)}
                        className="h-4 w-4 accent-accent"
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
