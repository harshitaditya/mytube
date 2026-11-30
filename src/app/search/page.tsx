"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Radio, Sparkles } from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { IndiaStateStrip } from "@/components/IndiaStateStrip";
import { InfiniteScrollTrigger } from "@/components/InfiniteScrollTrigger";
import { VideoCard } from "@/components/VideoCard";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import { getCountryOption, getIndiaStateOption, isIndiaRegion } from "@/lib/regions";
import { recordSearchQuery } from "@/lib/storage";
import { filterVideos } from "@/lib/unslop";
import type { VideoItem } from "@/types/youtube";

interface SearchResponse {
  items: VideoItem[];
  nextPageToken?: string;
}

function SearchContent() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q")?.trim() ?? "";
  const liveParam = searchParams.get("live") === "1";
  const durationParam = searchParams.get("duration") || "any";
  const aiReason = searchParams.get("aiReason") || "";

  const {
    hydrated,
    region,
    unslop,
    savedIds,
    blockedIds,
    handleToggleWatchLater,
    handleBlockChannel
  } = useLibraryState();

  const [duration, setDuration] = useState(durationParam);
  const [order, setOrder] = useState("relevance");
  const [liveOnly, setLiveOnly] = useState(liveParam);

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLiveOnly(liveParam);
  }, [liveParam]);

  useEffect(() => {
    setDuration(durationParam);
  }, [durationParam]);

  useEffect(() => {
    if (query) {
      recordSearchQuery(query);
    }
  }, [query]);

  const runSearch = useCallback(
    async (pageToken?: string) => {
      if (!hydrated || !query) return;
      if (pageToken) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const effectiveDuration =
          duration === "any" && unslop.longFormOnly ? "long" : duration;
        const params = new URLSearchParams({
          q: query,
          country: region.country,
          duration: effectiveDuration,
          order,
          eventType: liveOnly ? "live" : "none"
        });
        if (isIndiaRegion(region.country) && region.indiaState !== "ALL") {
          params.set("state", region.indiaState);
        }
        if (pageToken) {
          params.set("pageToken", pageToken);
        }

        const data = await apiFetch<SearchResponse>(`/api/youtube/search?${params.toString()}`);
        setVideos((prev) => (pageToken ? [...prev, ...data.items] : data.items));
        setNextPageToken(data.nextPageToken);
      } catch (err) {
        setError(err instanceof ClientApiError ? err.message : "Search request failed.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [hydrated, query, region.country, region.indiaState, duration, order, liveOnly, unslop.longFormOnly]
  );

  useEffect(() => {
    runSearch();
  }, [runSearch]);

  const visibleVideos = useMemo(
    () => filterVideos(videos, unslop, region.country, blockedIds),
    [videos, unslop, region.country, blockedIds]
  );

  const countryOpt = getCountryOption(region.country);
  const stateOpt = isIndiaRegion(region.country) ? getIndiaStateOption(region.indiaState) : null;

  if (!query) {
    return (
      <div className="rounded-xl border border-border bg-surface p-8 text-center sm:p-10">
        <p className="text-sm font-medium text-ink">Start typing in the search bar above.</p>
        <p className="mt-1 text-xs text-muted">
          Live recommendations adapt to your searches, followed channels, and {countryOpt.name}
          {stateOpt && stateOpt.code !== "ALL" ? ` (${stateOpt.name})` : ""}.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <IndiaStateStrip />

      {aiReason && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs text-ink">
          <Sparkles className="h-4 w-4 shrink-0 text-accent" />
          <span>{aiReason}</span>
        </div>
      )}

      <div className="flex flex-col gap-3 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-xs text-muted">
            Region: {countryOpt.name}
            {stateOpt && stateOpt.code !== "ALL" ? ` • State: ${stateOpt.name}` : ""}
          </p>
          <h1 className="mt-1 text-lg font-semibold text-white sm:text-xl">
            Results for &ldquo;{query}&rdquo;
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Duration"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            className="h-8 rounded-lg border border-border bg-surface px-2.5 text-ink focus:outline-none"
          >
            <option value="any">Any duration</option>
            <option value="short">Short (&lt; 4 min)</option>
            <option value="medium">Medium (4–20 min)</option>
            <option value="long">Long (&gt; 20 min)</option>
          </select>

          <select
            aria-label="Sort by"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
            className="h-8 rounded-lg border border-border bg-surface px-2.5 text-ink focus:outline-none"
          >
            <option value="relevance">Relevance</option>
            <option value="date">Upload date</option>
            <option value="viewCount">View count</option>
            <option value="rating">Rating</option>
          </select>

          <button
            type="button"
            onClick={() => setLiveOnly((prev) => !prev)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 font-medium transition ${
              liveOnly
                ? "border-accent bg-accent text-white"
                : "border-border bg-surface text-muted hover:text-ink"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>Live Only</span>
          </button>
        </div>
      </div>

      {error && <ApiErrorBanner message={error} onRetry={() => runSearch()} />}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      ) : visibleVideos.length === 0 && !error ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center sm:p-10">
          <p className="text-sm font-medium text-ink">No matching videos found.</p>
          <p className="mt-1 text-xs text-muted">
            Try clearing filters or toggling Unslop settings in the header.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {visibleVideos.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                countryCode={region.country}
                isSaved={savedIds.has(video.id)}
                onToggleWatchLater={handleToggleWatchLater}
                onBlockChannel={handleBlockChannel}
              />
            ))}
          </div>

          <InfiniteScrollTrigger
            hasMore={Boolean(nextPageToken)}
            loadingMore={loadingMore}
            onLoadMore={() => nextPageToken && runSearch(nextPageToken)}
          />
        </>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      }
    >
      <SearchContent />
    </Suspense>
  );
}
