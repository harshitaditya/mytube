"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Ban, Bookmark, BookmarkCheck, Check, ListPlus, Radio } from "lucide-react";
import { formatCompactNumber, formatDuration, formatRelativeDate } from "@/lib/format";
import { getPlayQueue, STORAGE_EVENT, togglePlayQueue } from "@/lib/storage";
import { isRegionBlocked } from "@/lib/unslop";
import type { VideoItem } from "@/types/youtube";

interface VideoCardProps {
  video: VideoItem;
  countryCode: string;
  isSaved: boolean;
  onToggleWatchLater: (video: VideoItem) => void;
  onBlockChannel?: (channel: { id: string; title: string }) => void;
  isQueued?: boolean;
  onToggleQueue?: (video: VideoItem) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "YT";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function VideoCard({
  video,
  countryCode,
  isSaved,
  onToggleWatchLater,
  onBlockChannel,
  isQueued: propIsQueued,
  onToggleQueue
}: VideoCardProps) {
  const [localQueued, setLocalQueued] = useState(false);

  useEffect(() => {
    if (propIsQueued !== undefined) return;
    const sync = () => {
      setLocalQueued(getPlayQueue().some((item) => item.id === video.id));
    };
    sync();
    window.addEventListener(STORAGE_EVENT, sync);
    return () => window.removeEventListener(STORAGE_EVENT, sync);
  }, [propIsQueued, video.id]);

  const isQueued = propIsQueued ?? localQueued;
  const handleQueueClick = () => {
    if (onToggleQueue) {
      onToggleQueue(video);
    } else {
      const res = togglePlayQueue(video);
      setLocalQueued(res.queued);
    }
  };

  const durationLabel = formatDuration(video.durationSeconds);
  const isLive = video.liveBroadcastContent === "live";
  const geoBlocked = isRegionBlocked(video, countryCode);

  return (
    <article className="group flex flex-col gap-2.5">
      <Link
        href={`/watch/${video.id}`}
        className="relative block aspect-video w-full overflow-hidden rounded-xl bg-surface"
      >
        {video.thumbnailUrl ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-muted">
            No thumbnail
          </div>
        )}

        <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
          {isLive ? (
            <span className="inline-flex items-center gap-1 rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-white">
              <Radio className="h-3 w-3" />
              LIVE
            </span>
          ) : durationLabel ? (
            <span className="rounded bg-black/85 px-1.5 py-0.5 text-[11px] font-medium text-white">
              {durationLabel}
            </span>
          ) : null}
        </div>

        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          {video.rank !== undefined && (
            <span className="rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-bold text-white">
              #{video.rank}
            </span>
          )}
          {video.sourceCountry && (
            <span className="rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold text-white">
              {video.sourceCountry}
            </span>
          )}
          {!video.sourceCountry && video.reasonLabel && (
            <span className="rounded bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white/95">
              {video.reasonLabel}
            </span>
          )}
          {geoBlocked && (
            <span className="rounded bg-black/80 px-2 py-0.5 text-[11px] font-medium text-amber-300">
              Restricted in {countryCode}
            </span>
          )}
          {video.embeddable === false && (
            <span className="rounded bg-black/80 px-2 py-0.5 text-[11px] font-medium text-muted">
              Opens on YouTube
            </span>
          )}
        </div>
      </Link>

      <div className="flex items-start gap-3">
        {video.channelId ? (
          <Link
            href={`/channel/${video.channelId}`}
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-elevated text-xs font-bold text-white"
          >
            {video.channelAvatarUrl ? (
              <img
                src={video.channelAvatarUrl}
                alt={video.channelTitle}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{getInitials(video.channelTitle)}</span>
            )}
          </Link>
        ) : (
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-elevated text-xs font-bold text-white">
            {getInitials(video.channelTitle)}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1">
            <Link
              href={`/watch/${video.id}`}
              className="line-clamp-2 text-sm font-semibold leading-snug text-ink hover:text-white"
            >
              {video.title}
            </Link>

            <div className="flex shrink-0 items-center gap-0.5 opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:transition [@media(hover:hover)]:group-hover:opacity-100">
              <button
                type="button"
                title={isQueued ? "In Play Queue (tap to remove)" : "Add to Play Queue"}
                onClick={handleQueueClick}
                className="rounded-full p-1.5 text-muted transition hover:bg-elevated hover:text-ink"
              >
                {isQueued ? (
                  <Check className="h-3.5 w-3.5 text-accent" />
                ) : (
                  <ListPlus className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                title={isSaved ? "Remove from Watch Later" : "Save to Watch Later"}
                onClick={() => onToggleWatchLater(video)}
                className="rounded-full p-1.5 text-muted transition hover:bg-elevated hover:text-ink"
              >
                {isSaved ? (
                  <BookmarkCheck className="h-3.5 w-3.5 text-accent" />
                ) : (
                  <Bookmark className="h-3.5 w-3.5" />
                )}
              </button>
              {onBlockChannel && video.channelId && (
                <button
                  type="button"
                  title={`Block ${video.channelTitle}`}
                  onClick={() => onBlockChannel({ id: video.channelId, title: video.channelTitle })}
                  className="rounded-full p-1.5 text-muted transition hover:bg-elevated hover:text-accent"
                >
                  <Ban className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <p className="mt-1 truncate text-xs text-muted">
            {video.channelId ? (
              <Link href={`/channel/${video.channelId}`} className="hover:text-ink">
                {video.channelTitle}
              </Link>
            ) : (
              video.channelTitle
            )}
          </p>
          <p className="text-xs text-muted">
            {video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : "YouTube"}
            {video.publishedAt ? ` • ${formatRelativeDate(video.publishedAt)}` : ""}
          </p>
        </div>
      </div>
    </article>
  );
}
