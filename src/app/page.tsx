"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock, Flame, Globe, Sparkles, Star } from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { IndiaStateStrip } from "@/components/IndiaStateStrip";
import { InfiniteScrollTrigger } from "@/components/InfiniteScrollTrigger";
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

type FeedTab = "for_you" | "trending" | "world" | "following";

interface TrendingResponse {
  items: VideoItem[];
  nextPageToken?: string;
}

interface WorldResponse {
  items: VideoItem[];
  nextPageTokens: Record<string, string>;
}

interface ForYouResponse {
  items: VideoItem[];
  personalized: boolean;
  nextTopicPageTokens: Record<string, string>;
  nextFallbackPageToken?: string;
}

function mergeUniqueVideos(prev: VideoItem[], incoming: VideoItem[]): VideoItem[] {
  const seen = new Set(prev.map((v) => v.id));
  const next = [...prev];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      next.push(item);
    }
  }
  return next;
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramTab = searchParams.get("tab");
  const initialTab: FeedTab =
    paramTab === "following" || paramTab === "trending" || paramTab === "world"
      ? paramTab
      : "for_you";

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
    handleToggleInterest,
    handleToggleUnslopSetting
  } = useLibraryState();

  const [tab, setTab] = useState<FeedTab>(initialTab);
  const [categoryId, setCategoryId] = useState("0");
  const [applyUnslopOnTrending, setApplyUnslopOnTrending] = useState(false);

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [worldTokens, setWorldTokens] = useState<Record<string, string>>({});
  const [topicTokens, setTopicTokens] = useState<Record<string, string>>({});
  const [fallbackToken, setFallbackToken] = useState<string | undefined>();

  const [personalized, setPersonalized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestVersionRef = useRef(0);

  useEffect(() => {
    if (
      paramTab === "for_you" ||
      paramTab === "following" ||
      paramTab === "trending" ||
      paramTab === "world"
    ) {
      setTab(paramTab);
    }
  }, [paramTab]);

  const switchTab = (next: FeedTab) => {
    setTab(next);
    router.replace(`/?tab=${next}`, { scroll: false });
  };

  const loadFeed = useCallback(
    async (isLoadMore = false) => {
      if (!hydrated) return;
      const version = isLoadMore ? requestVersionRef.current : ++requestVersionRef.current;

      if (isLoadMore) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        if (tab === "world") {
          const params = new URLSearchParams({
            world: "1",
            categoryId
          });
          if (unslop.longFormOnly) params.set("longForm", "1");
          if (isLoadMore && Object.keys(worldTokens).length > 0) {
            params.set("worldTokens", JSON.stringify(worldTokens));
          }

          const data = await apiFetch<WorldResponse>(`/api/youtube/feed?${params.toString()}`);
          if (version !== requestVersionRef.current) return;
          setVideos((prev) => (isLoadMore ? mergeUniqueVideos(prev, data.items) : data.items));
          setWorldTokens(data.nextPageTokens ?? {});
          setNextPageToken(undefined);
          setPersonalized(false);
        } else if (tab === "trending") {
          const params = new URLSearchParams({
            country: region.country,
            categoryId
          });
          if (isIndiaRegion(region.country) && region.indiaState !== "ALL") {
            params.set("state", region.indiaState);
          }
          if (unslop.longFormOnly) params.set("longForm", "1");
          if (isLoadMore && nextPageToken) {
            params.set("pageToken", nextPageToken);
          }

          const data = await apiFetch<TrendingResponse>(`/api/youtube/feed?${params.toString()}`);
          if (version !== requestVersionRef.current) return;
          setVideos((prev) => (isLoadMore ? mergeUniqueVideos(prev, data.items) : data.items));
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
              onlyFollowed: tab === "following",
              longForm: unslop.longFormOnly,
              topicPageTokens: isLoadMore ? topicTokens : undefined,
              fallbackPageToken: isLoadMore ? fallbackToken : undefined
            })
          });
          if (version !== requestVersionRef.current) return;
          setVideos((prev) => (isLoadMore ? mergeUniqueVideos(prev, data.items) : data.items));
          setTopicTokens(data.nextTopicPageTokens ?? {});
          setFallbackToken(data.nextFallbackPageToken);
          setPersonalized(data.personalized);
        }
      } catch (err) {
        if (version !== requestVersionRef.current) return;
        setError(err instanceof ClientApiError ? err.message : "Failed to load feed.");
      } finally {
        if (version === requestVersionRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      hydrated,
      tab,
      region.country,
      region.indiaState,
      categoryId,
      unslop.longFormOnly,
      tasteSignals.topics,
      tasteSignals.followedChannelIds,
      nextPageToken,
      worldTokens,
      topicTokens,
      fallbackToken
    ]
  );

  useEffect(() => {
    setNextPageToken(undefined);
    setWorldTokens({});
    setTopicTokens({});
    setFallbackToken(undefined);
    loadFeed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hydrated,
    tab,
    region.country,
    region.indiaState,
    categoryId,
    unslop.longFormOnly,
    tasteSignals.topics,
    tasteSignals.followedChannelIds
  ]);

  const isTrendingView = tab === "trending" || tab === "world";
  const bypassSlopFilters = isTrendingView && !applyUnslopOnTrending;

  const visibleVideos = useMemo(() => {
    const filtered = filterVideos(videos, unslop, region.country, blockedIds, {
      bypassSlopFilters
    });
    if (isTrendingView && !unslop.longFormOnly && !applyUnslopOnTrending) {
      return filtered.map((v, idx) => ({ ...v, rank: idx + 1 }));
    }
    return filtered;
  }, [
    videos,
    unslop,
    region.country,
    blockedIds,
    bypassSlopFilters,
    isTrendingView,
    applyUnslopOnTrending
  ]);

  const hasMore = useMemo(() => {
    if (tab === "following") return false;
    if (tab === "trending") return Boolean(nextPageToken);
    if (tab === "world") return Object.keys(worldTokens).length > 0;
    return Object.keys(topicTokens).length > 0 || Boolean(fallbackToken);
  }, [tab, nextPageToken, worldTokens, topicTokens, fallbackToken]);

  const countryOpt = getCountryOption(region.country);
  const stateOpt = isIndiaRegion(region.country) ? getIndiaStateOption(region.indiaState) : null;
  const regionLabel =
    stateOpt && stateOpt.code !== "ALL" ? `${stateOpt.name}, India` : countryOpt.name;

  return (
    <div className="space-y-4">
      {/* Sticky on md+ desktop where masthead is single-row; natural flow on phones so it never overlaps */}
      <div className="-mx-4 border-b border-border bg-canvas/95 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 md:sticky md:top-[57px] md:z-30 space-y-2.5">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar text-xs">
          <button
            type="button"
            onClick={() => switchTab("for_you")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "for_you" ? "bg-ink text-canvas" : "bg-elevated text-ink hover:bg-[#383838]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>For You</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab("trending")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "trending" ? "bg-ink text-canvas" : "bg-elevated text-ink hover:bg-[#383838]"
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            <span>Trending • {regionLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab("world")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "world" ? "bg-ink text-canvas" : "bg-elevated text-ink hover:bg-[#383838]"
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>World Trending</span>
          </button>

          <button
            type="button"
            onClick={() => switchTab("following")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              tab === "following" ? "bg-ink text-canvas" : "bg-elevated text-ink hover:bg-[#383838]"
            }`}
          >
            <Star className="h-3.5 w-3.5" />
            <span>Subscriptions ({followed.length})</span>
          </button>

          <button
            type="button"
            onClick={() => handleToggleUnslopSetting("longFormOnly")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition ${
              unslop.longFormOnly
                ? "border-accent bg-accent text-white"
                : "border-border bg-surface text-ink hover:bg-elevated"
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>Long-Form (20m+)</span>
          </button>

          {isTrendingView && (
            <button
              type="button"
              onClick={() => setApplyUnslopOnTrending((prev) => !prev)}
              className={`shrink-0 rounded-lg border px-3 py-1.5 font-medium transition ${
                applyUnslopOnTrending
                  ? "border-accent bg-accent/15 text-ink"
                  : "border-border bg-surface text-muted hover:text-ink"
              }`}
            >
              {applyUnslopOnTrending ? "Unslop: Filtered" : "Trending: Exact 1:1"}
            </button>
          )}
        </div>

        {isTrendingView && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar text-xs">
            {CATEGORIES.map((cat) => {
              const active = cat.id === categoryId;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryId(cat.id)}
                  className={`shrink-0 rounded-lg px-3 py-1 font-medium transition ${
                    active ? "bg-ink text-canvas" : "bg-surface text-muted hover:bg-elevated hover:text-ink"
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        )}

        {tab !== "world" && <IndiaStateStrip />}
      </div>

      {/* Tune Your Feed Interest Strip */}
      {tab === "for_you" && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs">
          <span className="font-medium text-ink">
            {interests.length === 0 ? "Pick interests to personalize:" : "Interests:"}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {INTEREST_TOPICS.map((topic) => {
              const active = interests.includes(topic);
              return (
                <button
                  key={topic}
                  type="button"
                  onClick={() => handleToggleInterest(topic)}
                  className={`rounded-full border px-2.5 py-1 font-medium transition ${
                    active
                      ? "border-accent bg-accent/15 text-white"
                      : "border-border bg-canvas text-muted hover:text-ink"
                  }`}
                >
                  {active ? "✓ " : "+ "}
                  {topic}
                </button>
              );
            })}
          </div>
          {personalized && (
            <span className="ml-auto text-[11px] text-muted">
              Personalized to your browser history &amp; follows
            </span>
          )}
        </div>
      )}

      {error && <ApiErrorBanner message={error} onRetry={() => loadFeed(false)} />}

      {loading ? (
        <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="space-y-2.5">
              <div className="aspect-video animate-pulse rounded-xl bg-surface" />
              <div className="flex gap-3">
                <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-surface" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-5/6 animate-pulse rounded bg-surface" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-surface" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : tab === "following" && followed.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center space-y-2 sm:p-10">
          <p className="text-sm font-medium text-ink">No subscriptions yet.</p>
          <p className="text-xs text-muted">
            Open any video or channel and click Subscribe / Follow to build your creator feed.
          </p>
        </div>
      ) : visibleVideos.length === 0 && !error ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center space-y-2 sm:p-10">
          <p className="text-sm font-medium text-ink">No videos match your current filters.</p>
          <p className="text-xs text-muted">
            Try turning off Long-Form (20m+) or adjusting Unslop filters in the top bar.
          </p>
        </div>
      ) : (
        <>
          {tab === "for_you" && history.length > 0 && (
            <section className="space-y-2.5">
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
                    className="group flex items-center gap-3 rounded-xl border border-border bg-surface p-2 transition hover:bg-elevated"
                  >
                    <div className="aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-canvas sm:w-28">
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

          {/* Responsive Video Grid (1 col phones -> 2 col sm/tablets -> 3 col lg -> 4 col xl -> 5 col 2xl) */}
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
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadMore={() => loadFeed(true)}
          />
        </>
      )}
    </div>
  );
}

export default function HomePage() {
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
      <HomeContent />
    </Suspense>
  );
}
