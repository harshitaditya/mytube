"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { VideoCard } from "@/components/VideoCard";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import {
  CATEGORIES,
  getCountryOption,
  getIndiaStateOption,
  isIndiaRegion
} from "@/lib/regions";
import { filterVideos } from "@/lib/unslop";
import type { VideoItem } from "@/types/youtube";

interface FeedResponse {
  items: VideoItem[];
  nextPageToken?: string;
  mode: "trending" | "state_filtered" | "category_search";
}

export default function HomePage() {
  const {
    hydrated,
    region,
    unslop,
    savedIds,
    blockedIds,
    handleToggleWatchLater,
    handleBlockChannel
  } = useLibraryState();

  const [categoryId, setCategoryId] = useState("0");
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  const loadFeed = useCallback(
    async (pageToken?: string) => {
      if (!hydrated) return;
      if (pageToken) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const params = new URLSearchParams({
          country: region.country,
          categoryId
        });
        if (isIndiaRegion(region.country) && region.indiaState !== "ALL") {
          params.set("state", region.indiaState);
        }
        if (pageToken) {
          params.set("pageToken", pageToken);
        }

        const data = await apiFetch<FeedResponse>(`/api/youtube/feed?${params.toString()}`);
        setVideos((prev) => (pageToken ? [...prev, ...data.items] : data.items));
        setNextPageToken(data.nextPageToken);
      } catch (err) {
        if (err instanceof ClientApiError) {
          setError({ message: err.message, code: err.code });
        } else {
          setError({ message: "Failed to load videos." });
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [hydrated, region.country, region.indiaState, categoryId]
  );

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  const visibleVideos = useMemo(
    () => filterVideos(videos, unslop, region.country, blockedIds),
    [videos, unslop, region.country, blockedIds]
  );
  const hiddenCount = Math.max(0, videos.length - visibleVideos.length);

  const countryOpt = getCountryOption(region.country);
  const stateOpt = isIndiaRegion(region.country) ? getIndiaStateOption(region.indiaState) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">
            {countryOpt.name}
            {stateOpt && stateOpt.code !== "ALL" ? ` / ${stateOpt.name}` : ""}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            {stateOpt && stateOpt.code !== "ALL"
              ? `${stateOpt.name} Highlights`
              : `${countryOpt.name} Feed`}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1">
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            <span>
              Unslop active{hiddenCount > 0 ? ` (${hiddenCount} filtered)` : ""}
            </span>
          </span>
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => {
          const active = cat.id === categoryId;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryId(cat.id)}
              className={`shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? "border-ink bg-ink text-canvas"
                  : "border-border bg-surface text-muted hover:border-ink/30 hover:text-ink"
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {error && (
        <ApiErrorBanner message={error.message} code={error.code} onRetry={() => loadFeed()} />
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-video animate-pulse rounded-lg border border-border bg-surface"
            />
          ))}
        </div>
      ) : visibleVideos.length === 0 && !error ? (
        <div className="rounded-lg border border-border bg-surface p-8 text-center">
          <p className="text-sm font-medium text-ink">No videos match the current filters.</p>
          <p className="mt-1 text-xs text-muted">
            Try switching categories or adjusting your Unslop filters in the top bar.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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

          {nextPageToken && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => loadFeed(nextPageToken)}
                className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-5 py-2 text-xs font-medium text-ink transition hover:bg-elevated disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{loadingMore ? "Loading..." : "Load More"}</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
