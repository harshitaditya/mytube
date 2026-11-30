"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { VideoCard } from "@/components/VideoCard";
import { useLibraryState } from "@/hooks/useLibraryState";
import { clearSearchHistory, clearWatchHistory } from "@/lib/storage";

type LibraryTab = "watch_later" | "followed" | "history" | "blocked";

function LibraryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramTab = searchParams.get("tab") as LibraryTab | null;

  const {
    region,
    unslop,
    watchLater,
    history,
    followed,
    blocked,
    savedIds,
    handleToggleWatchLater,
    handleToggleFollow,
    handleUnblockChannel,
    handleToggleUnslopSetting
  } = useLibraryState();

  const [tab, setTab] = useState<LibraryTab>(
    paramTab && ["watch_later", "followed", "history", "blocked"].includes(paramTab)
      ? paramTab
      : "watch_later"
  );

  useEffect(() => {
    if (paramTab && ["watch_later", "followed", "history", "blocked"].includes(paramTab)) {
      setTab(paramTab);
    }
  }, [paramTab]);

  const switchTab = (next: LibraryTab) => {
    setTab(next);
    router.replace(`/library?tab=${next}`, { scroll: false });
  };

  const tabs: Array<{ id: LibraryTab; label: string }> = [
    { id: "watch_later", label: `Watch Later (${watchLater.length})` },
    { id: "followed", label: `Subscriptions (${followed.length})` },
    { id: "history", label: `History (${history.length})` },
    { id: "blocked", label: `Blocked (${blocked.length})` }
  ];

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">Library</h1>
        <p className="mt-1 text-xs text-muted">
          Saved privately in your browser — no login required.
        </p>
      </div>

      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => switchTab(item.id)}
            className={`shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              tab === item.id
                ? "bg-ink text-canvas"
                : "bg-elevated text-ink hover:bg-[#383838]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "watch_later" &&
        (watchLater.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted sm:p-10">
            No videos in Watch Later yet. Click the bookmark icon on any video to save it here.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {watchLater.map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                countryCode={region.country}
                isSaved={savedIds.has(video.id)}
                onToggleWatchLater={handleToggleWatchLater}
              />
            ))}
          </div>
        ))}

      {tab === "followed" &&
        (followed.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted sm:p-10">
            You haven&apos;t subscribed to any channels yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {followed.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3"
              >
                <Link href={`/channel/${ch.id}`} className="flex min-w-0 items-center gap-3">
                  {ch.thumbnailUrl ? (
                    <img
                      src={ch.thumbnailUrl}
                      alt={ch.title}
                      className="h-10 w-10 rounded-full object-cover"
                    />
                  ) : (
                    <div className="h-10 w-10 rounded-full bg-elevated" />
                  )}
                  <span className="truncate text-sm font-medium text-ink hover:text-white">
                    {ch.title}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => handleToggleFollow(ch)}
                  className="shrink-0 rounded-lg bg-elevated px-3 py-1.5 text-xs text-ink hover:bg-[#383838]"
                >
                  Unsubscribe
                </button>
              </div>
            ))}
          </div>
        ))}

      {tab === "history" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5 text-xs">
            <label className="flex cursor-pointer items-center gap-2 font-medium text-ink">
              <input
                type="checkbox"
                checked={!unslop.pauseHistory}
                onChange={() => handleToggleUnslopSetting("pauseHistory")}
                className="accent-accent"
              />
              <span>Save watch history &amp; personalize For You</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={clearSearchHistory}
                className="rounded-lg bg-elevated px-3 py-1.5 text-ink hover:bg-[#383838]"
              >
                Clear Search History
              </button>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={clearWatchHistory}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-elevated px-3 py-1.5 text-ink hover:text-accent"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Watch History</span>
                </button>
              )}
            </div>
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted sm:p-10">
              No watch history recorded yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {history.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  countryCode={region.country}
                  isSaved={savedIds.has(video.id)}
                  onToggleWatchLater={handleToggleWatchLater}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "blocked" &&
        (blocked.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-muted sm:p-10">
            No blocked channels.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {blocked.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3"
              >
                <span className="truncate text-sm text-ink">{ch.title}</span>
                <button
                  type="button"
                  onClick={() => handleUnblockChannel(ch.id)}
                  className="shrink-0 rounded-lg bg-elevated px-3 py-1.5 text-xs text-ink hover:bg-[#383838]"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      }
    >
      <LibraryContent />
    </Suspense>
  );
}
