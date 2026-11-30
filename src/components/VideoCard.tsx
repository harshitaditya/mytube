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
    <article className="group flex flex-col overflow-hidden rounded-lg border border-border bg-surface transition hover:border-ink/30">
      <Link href={`/watch/${video.id}`} className="relative block aspect-video w-full overflow-hidden bg-elevated">
        {video.thumbnailUrl ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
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
          {geoBlocked && (
            <span className="rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
              Restricted in {countryCode}
            </span>
          )}
          {video.embeddable === false && (
            <span className="rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-medium text-muted">
              Opens on YouTube
            </span>
          )}
        </div>
      </Link>

      <div className="flex flex-1 flex-col justify-between gap-3 p-3">
        <div>
          <Link
            href={`/watch/${video.id}`}
            className="line-clamp-2 text-sm font-medium leading-snug text-ink transition hover:text-white"
          >
            {video.title}
          </Link>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted">
            {video.channelId ? (
              <Link
                href={`/channel/${video.channelId}`}
                className="truncate hover:text-ink"
              >
                {video.channelTitle}
              </Link>
            ) : (
              <span className="truncate">{video.channelTitle}</span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted">
          <span>
            {video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : "YouTube"}
            {video.publishedAt ? ` • ${formatRelativeDate(video.publishedAt)}` : ""}
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              title={isSaved ? "Remove from Watch Later" : "Save to Watch Later"}
              onClick={() => onToggleWatchLater(video)}
              className="rounded p-1 text-muted transition hover:bg-elevated hover:text-ink"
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
                className="rounded p-1 text-muted transition hover:bg-elevated hover:text-accent"
              >
                <Ban className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
