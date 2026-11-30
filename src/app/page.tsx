"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Flame, Loader2, Sparkles, Star } from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { HeroSpotlight } from "@/components/HeroSpotlight";
import { VideoCard } from "@/components/VideoCard";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import {
  CATEGORIES,
  getCountryOption,
  getIndiaStateOption,
  isIndiaRegion
} from "@/lib/regions";
import { INTEREST_TOPICS } from "@/lib/taste";
import { filterVideos } from "@/lib/unslop";
import type { VideoItem } from "@/types/youtube";

type FeedTab = "for_you" | "following" | "trending";

interface TrendingResponse {
  items: VideoItem[];
  nextPageToken?: string;
}

interface ForYouResponse {
  items: VideoItem[];
  personalized: boolean;
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramTab = searchParams.get("tab");
  const initialTab: FeedTab =
    paramTab === "following" || paramTab === "trending" ? paramTab : "for_you";

  const {
    hydrated,
    region,
    unslop,
    history,
    interests,
    followed,
    savedIds,
    blockedIds,
    tasteSignals,
    handleToggleWatchLater,
    handleBlockChannel,
    handleToggleInterest
  } = useLibraryState();

  const [tab, setTab] = useState<FeedTab>(initialTab);
  const [categoryId, setCategoryId] = useState("0");
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [personalized, setPersonalized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

  useEffect(() => {
    if (paramTab === "for_you" || paramTab === "following" || paramTab === "trending") {
      setTab(paramTab);
    }
  }, [paramTab]);

  const switchTab = (next: FeedTab) => {
    setTab(next);
    router.replace(`/?tab=${next}`, { scroll: false });
  };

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
        if (tab === "trending") {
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

          const data = await apiFetch<TrendingResponse>(`/api/youtube/feed?${params.toString()}`);
          setVideos((prev) => (pageToken ? [...prev, ...data.items] : data.items));
          setNextPageToken(data.nextPageToken);
          setPersonalized(false);
        } else {
          const data = await apiFetch<ForYouResponse>("/api/youtube/for-you", {
            method: "POST",
            body: JSON.stringify({
              country: region.country,
              state: isIndiaRegion(region.country) ? region.indiaState : "ALL",
              topics: tasteSignals.topics,
              followedChannelIds: tasteSignals.followedChannelIds,
              onlyFollowed: tab === "following"
            })
          });
          setVideos(data.items);
          setNextPageToken(undefined);
          setPersonalized(data.personalized);
        }
      } catch (err) {
        if (err instanceof ClientApiError) {
          setError({ message: err.message, code: err.code });
        } else {
          setError({ message: "Failed to load feed." });
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      hydrated,
      tab,
      region.country,
      region.indiaState,
      categoryId,
      tasteSignals.topics,
      tasteSignals.followedChannelIds
    ]
  );

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  const visibleVideos = useMemo(
    () => filterVideos(videos, unslop, region.country, blockedIds),
    [videos, unslop, region.country, blockedIds]
  );

  const countryOpt = getCountryOption(region.country);
  const stateOpt = isIndiaRegion(region.country) ? getIndiaStateOption(region.indiaState) : null;
  const regionLabel =
    stateOpt && stateOpt.code !== "ALL" ? `${stateOpt.name}, India` : countryOpt.name;

  const spotlightVideo = visibleVideos[0];
  const gridVideos = spotlightVideo ? visibleVideos.slice(1) : visibleVideos;
  const hiddenCount = Math.max(0, videos.length - visibleVideos.length);

  return (
    <div className="space-y-6">
      {/* Feed Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => switchTab("for_you")}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 font-medium transition ${
              tab === "for_you"
                ? "border-ink bg-ink text-canvas"
                : "border-border bg-surface text-muted hover:text-ink"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>For You</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab("following")}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 font-medium transition ${
              tab === "following"
                ? "border-ink bg-ink text-canvas"
                : "border-border bg-surface text-muted hover:text-ink"
            }`}
          >
            <Star className="h-3.5 w-3.5" />
            <span>Following ({followed.length})</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab("trending")}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 font-medium transition ${
              tab === "trending"
                ? "border-ink bg-ink text-canvas"
                : "border-border bg-surface text-muted hover:text-ink"
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            <span>Trending • {regionLabel}</span>
          </button>
        </div>

        <span className="text-xs text-muted">
          {tab === "for_you"
            ? personalized
              ? "Tailored to this browser's watch history & interests"
              : `Regional starter feed (${regionLabel})`
            : tab === "following"
              ? "Uploads from channels you follow"
              : `Top videos in ${regionLabel}`}
          {hiddenCount > 0 ? ` • ${hiddenCount} filtered by Unslop` : ""}
        </span>
      </div>

      {/* Tune Your Feed Interest Chips */}
      {tab === "for_you" && (
        <div className="rounded-xl border border-border bg-surface/70 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-ink">
              {interests.length === 0
                ? "Pick 2–3 interests to personalize your feed:"
                : "Your Interests (click to tune):"}
            </span>
            <span className="text-muted">Saved privately in this browser</span>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {INTEREST_TOPICS.map((topic) => {
              const active = interests.includes(topic);
              return (
                <button
                  key={topic}
                  type="button"
                  onClick={() => handleToggleInterest(topic)}
                  className={`rounded-full border px-3 py-1 font-medium transition ${
                    active
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-border bg-canvas text-muted hover:border-ink/30 hover:text-ink"
                  }`}
                >
                  {active ? "✓ " : "+ "}
                  {topic}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Trending Categories */}
      {tab === "trending" && (
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          {CATEGORIES.map((cat) => {
            const active = cat.id === categoryId;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryId(cat.id)}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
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
      )}

      {error && (
        <ApiErrorBanner message={error.message} code={error.code} onRetry={() => loadFeed()} />
      )}

      {loading ? (
        <div className="space-y-6">
          <div className="h-56 animate-pulse rounded-2xl border border-border bg-surface" />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-video animate-pulse rounded-xl bg-surface"
              />
            ))}
          </div>
        </div>
      ) : tab === "following" && followed.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-10 text-center space-y-2">
          <p className="text-sm font-medium text-ink">You aren&apos;t following any channels yet.</p>
          <p className="text-xs text-muted">
            Open any video or channel and click Follow to build your personal creator feed.
          </p>
        </div>
      ) : visibleVideos.length === 0 && !error ? (
        <div className="rounded-xl border border-border bg-surface p-10 text-center space-y-2">
          <p className="text-sm font-medium text-ink">No videos match your current filters.</p>
          <p className="text-xs text-muted">
            Try toggling Unslop settings or switching regions/topics.
          </p>
        </div>
      ) : (
        <>
          {spotlightVideo && (
            <HeroSpotlight
              video={spotlightVideo}
              regionLabel={regionLabel}
              isSaved={savedIds.has(spotlightVideo.id)}
              onToggleWatchLater={handleToggleWatchLater}
            />
          )}

          {tab === "for_you" && history.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
                  Jump Back In
                </h2>
                <Link href="/library?tab=history" className="text-xs text-muted hover:text-ink">
                  View all history
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {history.slice(0, 4).map((item) => (
                  <Link
                    key={item.id}
                    href={`/watch/${item.id}`}
                    className="group flex items-center gap-3 rounded-xl border border-border bg-surface p-2 transition hover:border-ink/30"
                  >
                    <div className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-elevated">
                      {item.thumbnailUrl && (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.title}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-xs font-medium text-ink group-hover:text-white">
                        {item.title}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-muted">{item.channelTitle}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
              {tab === "for_you"
                ? personalized
                  ? "Recommended For You"
                  : "Starter Feed"
                : tab === "following"
                  ? "Latest From Followed Channels"
                  : "Trending Now"}
            </h2>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {gridVideos.map((video) => (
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
          </section>

          {nextPageToken && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => loadFeed(nextPageToken)}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-5 py-2 text-xs font-medium text-ink transition hover:bg-elevated disabled:opacity-50"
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

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      }
    >
      <HomeContent />
    </Suspense>
  );
}
