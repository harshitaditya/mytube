"use client";

import Link from "next/link";
import { Ban, Bookmark, BookmarkCheck, Radio } from "lucide-react";
import { formatCompactNumber, formatDuration, formatRelativeDate } from "@/lib/format";
import { isRegionBlocked } from "@/lib/unslop";
import type { VideoItem } from "@/types/youtube";

interface VideoCardProps {
  video: VideoItem;
  countryCode: string;
  isSaved: boolean;
  onToggleWatchLater: (video: VideoItem) => void;
  onBlockChannel?: (channel: { id: string; title: string }) => void;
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
  onBlockChannel
}: VideoCardProps) {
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
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-muted">
            No thumbnail
          </div>
        )}

        <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
          {isLive ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
              <Radio className="h-3 w-3" />
              LIVE
            </span>
          ) : durationLabel ? (
            <span className="rounded-md bg-black/85 px-1.5 py-0.5 text-[11px] font-medium text-white">
              {durationLabel}
            </span>
          ) : null}
        </div>

        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          {video.reasonLabel && (
            <span className="rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white/95 backdrop-blur">
              {video.reasonLabel}
            </span>
          )}
          {geoBlocked && (
            <span className="rounded-md bg-black/80 px-2 py-0.5 text-[11px] font-medium text-amber-300">
              Restricted in {countryCode}
            </span>
          )}
          {video.embeddable === false && (
            <span className="rounded-md bg-black/80 px-2 py-0.5 text-[11px] font-medium text-muted">
              Opens on YouTube
            </span>
          )}
        </div>
      </Link>

      <div className="flex items-start gap-2.5 px-0.5">
        {video.channelId ? (
          <Link
            href={`/channel/${video.channelId}`}
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-elevated text-[11px] font-semibold text-ink ring-1 ring-border"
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
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-elevated text-[11px] font-semibold text-ink">
            {getInitials(video.channelTitle)}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <Link
            href={`/watch/${video.id}`}
            className="line-clamp-2 text-sm font-medium leading-snug text-ink transition group-hover:text-white"
          >
            {video.title}
          </Link>

          <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
            <div className="min-w-0 truncate">
              {video.channelId ? (
                <Link href={`/channel/${video.channelId}`} className="hover:text-ink">
                  {video.channelTitle}
                </Link>
              ) : (
                <span>{video.channelTitle}</span>
              )}
              <span>
                {video.viewCount !== undefined ? ` • ${formatCompactNumber(video.viewCount)}` : ""}
                {video.publishedAt ? ` • ${formatRelativeDate(video.publishedAt)}` : ""}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-0.5 opacity-90 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
              <button
                type="button"
                title={isSaved ? "Remove from Watch Later" : "Save to Watch Later"}
                onClick={() => onToggleWatchLater(video)}
                className="rounded-md p-1 text-muted transition hover:bg-elevated hover:text-ink"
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
                  title={`Block ${video.channelTitle} (Unslop)`}
                  onClick={() => onBlockChannel({ id: video.channelId, title: video.channelTitle })}
                  className="rounded-md p-1 text-muted transition hover:bg-elevated hover:text-accent"
                >
                  <Ban className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
