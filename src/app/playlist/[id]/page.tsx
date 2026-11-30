"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { InfiniteScrollTrigger } from "@/components/InfiniteScrollTrigger";
import { VideoCard } from "@/components/VideoCard";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import { filterVideos } from "@/lib/unslop";
import type { PlaylistItem, VideoItem } from "@/types/youtube";

interface PlaylistResponse {
  playlist: PlaylistItem;
  items: VideoItem[];
  nextPageToken?: string;
}

export default function PlaylistPage() {
  const { id } = useParams<{ id: string }>();
  const {
    region,
    unslop,
    savedIds,
    blockedIds,
    handleToggleWatchLater,
    handleBlockChannel
  } = useLibraryState();

  const [playlist, setPlaylist] = useState<PlaylistItem | null>(null);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPlaylist = useCallback(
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
        const res = await apiFetch<PlaylistResponse>(`/api/youtube/playlist?${params.toString()}`);
        setPlaylist(res.playlist);
        setVideos((prev) => (pageToken ? [...prev, ...res.items] : res.items));
        setNextPageToken(res.nextPageToken);
      } catch (err) {
        setError(err instanceof ClientApiError ? err.message : "Failed to load playlist.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [id]
  );

  useEffect(() => {
    loadPlaylist();
  }, [loadPlaylist]);

  const visibleVideos = useMemo(
    () => filterVideos(videos, unslop, region.country, blockedIds),
    [videos, unslop, region.country, blockedIds]
  );

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, idx) => (
          <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
        ))}
      </div>
    );
  }

  if (error) {
    return <ApiErrorBanner message={error} onRetry={() => loadPlaylist()} />;
  }

  if (!playlist) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-surface p-4 sm:p-5">
        <p className="text-xs uppercase tracking-wider text-muted">Playlist</p>
        <h1 className="mt-1 text-xl font-bold text-white sm:text-2xl">{playlist.title}</h1>
        <p className="mt-1 text-xs text-muted">
          {playlist.channelId ? (
            <Link href={`/channel/${playlist.channelId}`} className="hover:text-ink">
              {playlist.channelTitle}
            </Link>
          ) : (
            playlist.channelTitle
          )}
          {playlist.itemCount !== undefined ? ` • ${playlist.itemCount} videos` : ""}
        </p>
        {playlist.description && (
          <p className="mt-3 max-w-3xl text-xs leading-relaxed text-muted">{playlist.description}</p>
        )}
      </div>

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
        onLoadMore={() => nextPageToken && loadPlaylist(nextPageToken)}
      />
    </div>
  );
}
