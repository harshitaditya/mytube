"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Bookmark,
  BookmarkCheck,
  Check,
  ExternalLink,
  EyeOff,
  Plus,
  ThumbsUp
} from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import { formatCompactNumber, formatDuration, formatRelativeDate } from "@/lib/format";
import { recordWatchHistory } from "@/lib/storage";
import { filterVideos, isRegionBlocked } from "@/lib/unslop";
import type { ChannelItem, VideoItem } from "@/types/youtube";

interface VideoDetailResponse {
  video: VideoItem;
  channel: ChannelItem | null;
  moreFromChannel: VideoItem[];
  relatedVideos: VideoItem[];
}

export default function WatchPage() {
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

  const [data, setData] = useState<VideoDetailResponse | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"related" | "channel">("related");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const [showFullDesc, setShowFullDesc] = useState(false);

  const loadVideo = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<VideoDetailResponse>(
        `/api/youtube/video?id=${encodeURIComponent(id)}`
      );
      setData(res);
      recordWatchHistory(res.video);
    } catch (err) {
      if (err instanceof ClientApiError) {
        setError({ message: err.message, code: err.code });
      } else {
        setError({ message: "Failed to load video." });
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadVideo();
  }, [loadVideo]);

  const relatedList = useMemo(() => {
    if (!data) return [];
    return filterVideos(data.relatedVideos ?? [], unslop, region.country, blockedIds);
  }, [data, unslop, region.country, blockedIds]);

  const channelList = useMemo(() => {
    if (!data) return [];
    return filterVideos(data.moreFromChannel ?? [], unslop, region.country, blockedIds);
  }, [data, unslop, region.country, blockedIds]);

  const activeSidebarVideos = sidebarTab === "related" && relatedList.length > 0 ? relatedList : channelList;

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="aspect-video w-full animate-pulse rounded-2xl border border-border bg-surface" />
        <div className="h-8 w-2/3 animate-pulse rounded-lg bg-surface" />
      </div>
    );
  }

  if (error) {
    return <ApiErrorBanner message={error.message} code={error.code} onRetry={loadVideo} />;
  }

  if (!data) return null;

  const { video, channel } = data;
  const isSaved = savedIds.has(video.id);
  const isFollowing = followedIds.has(video.channelId);
  const geoBlocked = isRegionBlocked(video, region.country);
  const showSidebar = !unslop.focusMode && (relatedList.length > 0 || channelList.length > 0);

  return (
    <div className={`grid gap-6 ${showSidebar ? "lg:grid-cols-[1fr_360px]" : "mx-auto max-w-5xl"}`}>
      <div className="space-y-4">
        <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-border bg-black shadow-2xl">
          {video.embeddable === false ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm font-medium text-ink">
                The uploader disabled third-party embedding for this video.
              </p>
              <a
                href={`https://www.youtube.com/watch?v=${video.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-medium text-white hover:opacity-90"
              >
                <span>Open on YouTube</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          ) : (
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`}
              title={video.title}
              className="h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          )}
        </div>

        {geoBlocked && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
            Heads up: the uploader marked this video as restricted in {region.country}. If playback
            fails from your network, it is geo-blocked by the rights holder.
          </div>
        )}

        <div className="space-y-4 rounded-2xl border border-border bg-surface p-5">
          <h1 className="text-lg font-semibold leading-snug text-ink sm:text-xl">{video.title}</h1>

          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
            <div className="flex items-center gap-3">
              {channel?.thumbnailUrl && (
                <Link href={`/channel/${video.channelId}`}>
                  <img
                    src={channel.thumbnailUrl}
                    alt={video.channelTitle}
                    className="h-10 w-10 rounded-full border border-border object-cover"
                  />
                </Link>
              )}
              <div>
                <Link
                  href={`/channel/${video.channelId}`}
                  className="text-sm font-medium text-ink hover:text-white"
                >
                  {video.channelTitle}
                </Link>
                {channel?.subscriberCount !== undefined && (
                  <p className="text-xs text-muted">
                    {formatCompactNumber(channel.subscriberCount)} subscribers
                  </p>
                )}
              </div>

              {video.channelId && (
                <button
                  type="button"
                  onClick={() =>
                    handleToggleFollow({
                      id: video.channelId,
                      title: video.channelTitle,
                      thumbnailUrl: channel?.thumbnailUrl
                    })
                  }
                  className={`ml-2 inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition ${
                    isFollowing
                      ? "border-ink bg-ink text-canvas"
                      : "border-border bg-elevated text-ink hover:bg-border"
                  }`}
                >
                  {isFollowing ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  <span>{isFollowing ? "Following" : "Follow"}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {video.likeCount !== undefined && (
                <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-canvas px-3 text-muted">
                  <ThumbsUp className="h-3.5 w-3.5" />
                  <span>{formatCompactNumber(video.likeCount)}</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => handleToggleWatchLater(video)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 font-medium text-ink transition hover:bg-elevated"
              >
                {isSaved ? (
                  <BookmarkCheck className="h-3.5 w-3.5 text-accent" />
                ) : (
                  <Bookmark className="h-3.5 w-3.5" />
                )}
                <span>{isSaved ? "Saved" : "Watch Later"}</span>
              </button>

              {video.channelId && (
                <button
                  type="button"
                  onClick={() =>
                    handleBlockChannel({ id: video.channelId, title: video.channelTitle })
                  }
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-canvas px-3 text-muted transition hover:text-accent"
                  title="Hide this channel from your feeds"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>Block</span>
                </button>
              )}

              <a
                href={`https://www.youtube.com/watch?v=${video.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-canvas px-3 text-muted transition hover:text-ink"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>YouTube</span>
              </a>
            </div>
          </div>

          <div className="space-y-2 text-xs text-muted">
            <p className="font-medium text-ink">
              {video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : ""}
              {video.publishedAt ? ` • ${formatRelativeDate(video.publishedAt)}` : ""}
            </p>
            {video.description && (
              <div>
                <p className={`whitespace-pre-wrap leading-relaxed ${showFullDesc ? "" : "line-clamp-3"}`}>
                  {video.description}
                </p>
                <button
                  type="button"
                  onClick={() => setShowFullDesc((prev) => !prev)}
                  className="mt-1 font-medium text-ink hover:underline"
                >
                  {showFullDesc ? "Show less" : "Show more"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {unslop.focusMode ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface p-3 text-xs text-muted">
          <EyeOff className="h-3.5 w-3.5" />
          <span>Focus Mode is on — sidebar recommendations hidden.</span>
        </div>
      ) : (
        showSidebar && (
          <aside className="space-y-3">
            <div className="flex items-center gap-2 text-xs">
              {relatedList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSidebarTab("related")}
                  className={`rounded-full border px-3 py-1 font-medium transition ${
                    sidebarTab === "related"
                      ? "border-ink bg-ink text-canvas"
                      : "border-border bg-surface text-muted hover:text-ink"
                  }`}
                >
                  Related
                </button>
              )}
              {channelList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSidebarTab("channel")}
                  className={`rounded-full border px-3 py-1 font-medium transition ${
                    sidebarTab === "channel" || relatedList.length === 0
                      ? "border-ink bg-ink text-canvas"
                      : "border-border bg-surface text-muted hover:text-ink"
                  }`}
                >
                  From {video.channelTitle}
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {activeSidebarVideos.map((item) => (
                <Link
                  key={item.id}
                  href={`/watch/${item.id}`}
                  className="group flex gap-3 rounded-xl p-1.5 transition hover:bg-surface"
                >
                  <div className="relative aspect-video w-36 shrink-0 overflow-hidden rounded-lg bg-elevated">
                    {item.thumbnailUrl && (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    )}
                    {item.durationSeconds ? (
                      <span className="absolute bottom-1 right-1 rounded bg-black/85 px-1 py-0.5 text-[10px] font-medium text-white">
                        {formatDuration(item.durationSeconds)}
                      </span>
                    ) : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-xs font-medium leading-snug text-ink group-hover:text-white">
                      {item.title}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-muted">{item.channelTitle}</p>
                    <p className="text-[11px] text-muted">
                      {item.viewCount !== undefined ? `${formatCompactNumber(item.viewCount)} views` : ""}
                      {item.publishedAt ? ` • ${formatRelativeDate(item.publishedAt)}` : ""}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </aside>
        )
      )}
    </div>
  );
}
