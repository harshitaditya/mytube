"use client";

import Link from "next/link";
import { Bookmark, BookmarkCheck, Play } from "lucide-react";
import { formatCompactNumber, formatDuration } from "@/lib/format";
import type { VideoItem } from "@/types/youtube";

interface HeroSpotlightProps {
  video: VideoItem;
  regionLabel: string;
  isSaved: boolean;
  onToggleWatchLater: (video: VideoItem) => void;
}

export function HeroSpotlight({
  video,
  regionLabel,
  isSaved,
  onToggleWatchLater
}: HeroSpotlightProps) {
  const duration = formatDuration(video.durationSeconds);

  return (
    <section className="relative overflow-hidden rounded-2xl border border-border bg-surface">
      {video.thumbnailUrl && (
        <img
          src={video.thumbnailUrl}
          alt={video.title}
          className="absolute inset-0 h-full w-full object-cover opacity-35 blur-[2px] scale-105"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-r from-canvas via-canvas/85 to-canvas/40" />

      <div className="relative z-10 flex flex-col justify-between gap-6 p-6 sm:p-8 lg:flex-row lg:items-end">
        <div className="max-w-2xl space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-black/60 px-3 py-1 font-medium text-ink backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              <span>{video.reasonLabel || "Spotlight"}</span>
              <span className="text-muted">•</span>
              <span className="text-muted">{regionLabel}</span>
            </span>
          </div>

          <h2 className="line-clamp-2 text-xl font-semibold tracking-tight text-white sm:text-3xl">
            {video.title}
          </h2>

          <p className="text-xs text-muted sm:text-sm">
            {video.channelTitle}
            {video.viewCount !== undefined ? ` • ${formatCompactNumber(video.viewCount)} views` : ""}
            {duration ? ` • ${duration}` : ""}
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Link
              href={`/watch/${video.id}`}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-5 text-xs font-semibold text-white transition hover:opacity-90"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Watch Now</span>
            </Link>

            <button
              type="button"
              onClick={() => onToggleWatchLater(video)}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-surface/80 px-4 text-xs font-medium text-ink backdrop-blur transition hover:bg-elevated"
            >
              {isSaved ? (
                <BookmarkCheck className="h-3.5 w-3.5 text-accent" />
              ) : (
                <Bookmark className="h-3.5 w-3.5" />
              )}
              <span>{isSaved ? "Saved" : "Watch Later"}</span>
            </button>
          </div>
        </div>

        <Link
          href={`/watch/${video.id}`}
          className="hidden aspect-video w-72 shrink-0 overflow-hidden rounded-xl border border-border bg-elevated shadow-2xl transition hover:scale-[1.02] lg:block"
        >
          {video.thumbnailUrl && (
            <img
              src={video.thumbnailUrl}
              alt={video.title}
              className="h-full w-full object-cover"
            />
          )}
        </Link>
      </div>
    </section>
  );
}
