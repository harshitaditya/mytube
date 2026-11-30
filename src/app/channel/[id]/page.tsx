"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Ban, Check, ListVideo, Loader2, Plus } from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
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
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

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
        if (err instanceof ClientApiError) {
          setError({ message: err.message, code: err.code });
        } else {
          setError({ message: "Failed to load channel." });
        }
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
        <div className="h-36 animate-pulse rounded-lg border border-border bg-surface" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="aspect-video animate-pulse rounded-lg bg-surface" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return <ApiErrorBanner message={error.message} code={error.code} onRetry={() => loadChannel()} />;
  }

  if (!channel) return null;

  const isFollowing = followedIds.has(channel.id);

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-lg border border-border bg-surface">
        {channel.bannerUrl && (
          <div className="h-32 w-full overflow-hidden bg-elevated sm:h-44">
            <img
              src={channel.bannerUrl}
              alt={`${channel.title} banner`}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            {channel.thumbnailUrl && (
              <img
                src={channel.thumbnailUrl}
                alt={channel.title}
                className="h-16 w-16 rounded-full border border-border object-cover"
              />
            )}
            <div>
              <h1 className="text-xl font-semibold text-ink">{channel.title}</h1>
              <p className="mt-1 text-xs text-muted">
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

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() =>
                handleToggleFollow({
                  id: channel.id,
                  title: channel.title,
                  thumbnailUrl: channel.thumbnailUrl
                })
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-4 font-medium transition ${
                isFollowing
                  ? "border-ink bg-ink text-canvas"
                  : "border-border bg-elevated text-ink hover:bg-border"
              }`}
            >
              {isFollowing ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{isFollowing ? "Following" : "Follow Channel"}</span>
            </button>

            <button
              type="button"
              onClick={() => handleBlockChannel({ id: channel.id, title: channel.title })}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-canvas px-3 text-muted transition hover:text-accent"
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
          className={`rounded-md border px-3 py-1.5 font-medium transition ${
            tab === "videos"
              ? "border-ink bg-ink text-canvas"
              : "border-border bg-surface text-muted hover:text-ink"
          }`}
        >
          Uploads
        </button>
        <button
          type="button"
          onClick={() => setTab("playlists")}
          className={`rounded-md border px-3 py-1.5 font-medium transition ${
            tab === "playlists"
              ? "border-ink bg-ink text-canvas"
              : "border-border bg-surface text-muted hover:text-ink"
          }`}
        >
          Playlists ({playlists.length})
        </button>
      </div>

      {tab === "videos" ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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
          {nextPageToken && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => loadChannel(nextPageToken)}
                className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-5 py-2 text-xs font-medium text-ink transition hover:bg-elevated disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{loadingMore ? "Loading..." : "Load More"}</span>
              </button>
            </div>
          )}
        </>
      ) : playlists.length === 0 ? (
        <p className="text-sm text-muted">No public playlists found for this channel.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {playlists.map((pl) => (
            <Link
              key={pl.id}
              href={`/playlist/${pl.id}`}
              className="group overflow-hidden rounded-lg border border-border bg-surface transition hover:border-ink/30"
            >
              <div className="relative aspect-video bg-elevated">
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
