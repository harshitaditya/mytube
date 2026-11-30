"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { VideoCard } from "@/components/VideoCard";
import { useLibraryState } from "@/hooks/useLibraryState";
import { clearWatchHistory, getCustomApiKey, saveCustomApiKey } from "@/lib/storage";

type LibraryTab = "watch_later" | "followed" | "history" | "blocked" | "settings";

export default function LibraryPage() {
  const {
    region,
    watchLater,
    history,
    followed,
    blocked,
    savedIds,
    handleToggleWatchLater,
    handleToggleFollow,
    handleUnblockChannel
  } = useLibraryState();

  const [tab, setTab] = useState<LibraryTab>("watch_later");
  const [apiKey, setApiKey] = useState("");
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setApiKey(getCustomApiKey());
  }, []);

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    saveCustomApiKey(apiKey);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2500);
  };

  const tabs: Array<{ id: LibraryTab; label: string }> = [
    { id: "watch_later", label: `Watch Later (${watchLater.length})` },
    { id: "followed", label: `Followed Channels (${followed.length})` },
    { id: "history", label: `History (${history.length})` },
    { id: "blocked", label: `Blocked (${blocked.length})` },
    { id: "settings", label: "API Settings" }
  ];

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Library</h1>
        <p className="mt-1 text-xs text-muted">
          Saved locally in your browser — no YouTube login required.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition ${
              tab === item.id
                ? "border-ink bg-ink text-canvas"
                : "border-border bg-surface text-muted hover:text-ink"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "watch_later" &&
        (watchLater.length === 0 ? (
          <div className="rounded-lg border border-border bg-surface p-8 text-center text-sm text-muted">
            No videos in Watch Later yet. Click the bookmark icon on any video card to save it here.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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
          <div className="rounded-lg border border-border bg-surface p-8 text-center text-sm text-muted">
            You haven&apos;t followed any channels yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {followed.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
              >
                <Link href={`/channel/${ch.id}`} className="flex min-w-0 items-center gap-3">
                  {ch.thumbnailUrl ? (
                    <img
                      src={ch.thumbnailUrl}
                      alt={ch.title}
                      className="h-10 w-10 rounded-full border border-border object-cover"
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
                  className="rounded-md border border-border bg-canvas px-2.5 py-1 text-xs text-muted hover:text-ink"
                >
                  Unfollow
                </button>
              </div>
            ))}
          </div>
        ))}

      {tab === "history" && (
        <div className="space-y-4">
          {history.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={clearWatchHistory}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-muted hover:text-accent"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear History</span>
              </button>
            </div>
          )}
          {history.length === 0 ? (
            <div className="rounded-lg border border-border bg-surface p-8 text-center text-sm text-muted">
              No watch history recorded yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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
          <div className="rounded-lg border border-border bg-surface p-8 text-center text-sm text-muted">
            No blocked channels. Use the block icon on any video card to hide low-quality channels.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {blocked.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3"
              >
                <span className="truncate text-sm text-ink">{ch.title}</span>
                <button
                  type="button"
                  onClick={() => handleUnblockChannel(ch.id)}
                  className="rounded-md border border-border bg-canvas px-2.5 py-1 text-xs text-ink hover:bg-elevated"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        ))}

      {tab === "settings" && (
        <div className="max-w-xl rounded-lg border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-ink">Personal YouTube Data API v3 Key</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Optional: if the server does not configure <code>YOUTUBE_API_KEY</code> or hits its
            shared daily quota, paste your own Google Cloud YouTube Data API v3 key here. It is
            stored only in your browser&apos;s <code>localStorage</code>.
          </p>
          <form onSubmit={handleSaveKey} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIza..."
                className="h-9 w-full rounded-md border border-border bg-canvas pl-9 pr-3 text-xs text-ink placeholder:text-muted focus:border-ink/50 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-md bg-accent px-4 text-xs font-medium text-white transition hover:opacity-90"
            >
              Save Key
            </button>
          </form>
          {savedToast && <p className="mt-2 text-xs text-emerald-400">API key saved locally.</p>}
        </div>
      )}
    </div>
  );
}
