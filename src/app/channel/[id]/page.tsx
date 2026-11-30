"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Ban, Check, ListVideo, Plus } from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { InfiniteScrollTrigger } from "@/components/InfiniteScrollTrigger";
import { VideoCard } from "@/components/VideoCard";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import { formatCompactNumber } from "@/lib/format";
import { filterVideos } from "@/lib/unslop";
import type { ChannelItem, PlaylistItem, VideoItem } from "@/types/youtube";

interface ChannelResponse {
  channel: ChannelItem;
  videos: VideoItem[];
  playlists: PlaylistItem[];
  nextPageToken?: string;
}

export default function ChannelPage() {
  const { id } = useParams<{ id: string }>();
  const {
    region,
    unslop,
    savedIds,
    followedIds,
    blockedIds,
    handleToggleWatchLater,
    handleToggleFollow,
    handleBlockChannel
  } = useLibraryState();

  const [tab, setTab] = useState<"videos" | "playlists">("videos");
  const [channel, setChannel] = useState<ChannelItem | null>(null);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadChannel = useCallback(
    async (pageToken?: string) => {
      if (!id) return;
      if (pageToken) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const params = new URLSearchParams({ id });
        if (pageToken) params.set("pageToken", pageToken);
        const res = await apiFetch<ChannelResponse>(`/api/youtube/channel?${params.toString()}`);
        setChannel(res.channel);
        setVideos((prev) => (pageToken ? [...prev, ...res.videos] : res.videos));
        if (!pageToken) setPlaylists(res.playlists);
        setNextPageToken(res.nextPageToken);
      } catch (err) {
        setError(err instanceof ClientApiError ? err.message : "Failed to load channel.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [id]
  );

  useEffect(() => {
    loadChannel();
  }, [loadChannel]);

  const visibleVideos = useMemo(
    () => filterVideos(videos, unslop, region.country, blockedIds),
    [videos, unslop, region.country, blockedIds]
  );

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-xl bg-surface" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return <ApiErrorBanner message={error} onRetry={() => loadChannel()} />;
  }

  if (!channel) return null;

  const isFollowing = followedIds.has(channel.id);

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        {channel.bannerUrl && (
          <div className="h-28 w-full overflow-hidden bg-elevated sm:h-44">
            <img
              src={channel.bannerUrl}
              alt={`${channel.title} banner`}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
            {channel.thumbnailUrl && (
              <img
                src={channel.thumbnailUrl}
                alt={channel.title}
                className="h-14 w-14 shrink-0 rounded-full object-cover sm:h-16 sm:w-16"
              />
            )}
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-white sm:text-xl">{channel.title}</h1>
              <p className="mt-1 truncate text-xs text-muted">
                {channel.customUrl ? `${channel.customUrl} • ` : ""}
                {channel.subscriberCount !== undefined
                  ? `${formatCompactNumber(channel.subscriberCount)} subscribers`
                  : ""}
                {channel.videoCount !== undefined
                  ? ` • ${formatCompactNumber(channel.videoCount)} videos`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() =>
                handleToggleFollow({
                  id: channel.id,
                  title: channel.title,
                  thumbnailUrl: channel.thumbnailUrl
                })
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 font-semibold transition ${
                isFollowing
                  ? "bg-elevated text-ink hover:bg-[#383838]"
                  : "bg-white text-black hover:bg-white/90"
              }`}
            >
              {isFollowing ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{isFollowing ? "Subscribed" : "Subscribe"}</span>
            </button>

            <button
              type="button"
              onClick={() => handleBlockChannel({ id: channel.id, title: channel.title })}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-muted transition hover:bg-[#383838] hover:text-accent"
            >
              <Ban className="h-3.5 w-3.5" />
              <span>Block</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex gap-2 border-b border-border pb-3 text-xs">
        <button
          type="button"
          onClick={() => setTab("videos")}
          className={`rounded-lg px-3.5 py-1.5 font-medium transition ${
            tab === "videos" ? "bg-ink text-canvas" : "bg-surface text-muted hover:text-ink"
          }`}
        >
          Uploads
        </button>
        <button
          type="button"
          onClick={() => setTab("playlists")}
          className={`rounded-lg px-3.5 py-1.5 font-medium transition ${
            tab === "playlists" ? "bg-ink text-canvas" : "bg-surface text-muted hover:text-ink"
          }`}
        >
          Playlists ({playlists.length})
        </button>
      </div>

      {tab === "videos" ? (
        <>
          <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {visibleVideos.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                countryCode={region.country}
                isSaved={savedIds.has(video.id)}
                onToggleWatchLater={handleToggleWatchLater}
              />
            ))}
          </div>

          <InfiniteScrollTrigger
            hasMore={Boolean(nextPageToken)}
            loadingMore={loadingMore}
            onLoadMore={() => nextPageToken && loadChannel(nextPageToken)}
          />
        </>
      ) : playlists.length === 0 ? (
        <p className="text-sm text-muted">No public playlists found for this channel.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {playlists.map((pl) => (
            <Link
              key={pl.id}
              href={`/playlist/${pl.id}`}
              className="group overflow-hidden rounded-xl bg-surface transition hover:bg-elevated"
            >
              <div className="relative aspect-video bg-canvas">
                {pl.thumbnailUrl && (
                  <img
                    src={pl.thumbnailUrl}
                    alt={pl.title}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                )}
                <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded bg-black/85 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  <ListVideo className="h-3 w-3" />
                  {pl.itemCount ?? 0} videos
                </span>
              </div>
              <div className="p-3">
                <h3 className="line-clamp-2 text-sm font-medium text-ink group-hover:text-white">
                  {pl.title}
                </h3>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
