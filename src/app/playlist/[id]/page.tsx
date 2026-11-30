"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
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
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);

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
        if (err instanceof ClientApiError) {
          setError({ message: err.message, code: err.code });
        } else {
          setError({ message: "Failed to load playlist." });
        }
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
          <div key={idx} className="aspect-video animate-pulse rounded-lg bg-surface" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <ApiErrorBanner message={error.message} code={error.code} onRetry={() => loadPlaylist()} />
    );
  }

  if (!playlist) return null;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border bg-surface p-5">
        <p className="text-xs uppercase tracking-wider text-muted">Playlist</p>
        <h1 className="mt-1 text-2xl font-semibold text-ink">{playlist.title}</h1>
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
            onClick={() => loadPlaylist(nextPageToken)}
            className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-5 py-2 text-xs font-medium text-ink transition hover:bg-elevated disabled:opacity-50"
          >
            {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{loadingMore ? "Loading..." : "Load More"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
