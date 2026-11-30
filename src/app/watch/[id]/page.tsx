"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Bookmark,
  BookmarkCheck,
  Check,
  Clock,
  ExternalLink,
  EyeOff,
  Loader2,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsUp
} from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import { formatCompactNumber, formatDuration, formatRelativeDate } from "@/lib/format";
import { recordWatchHistory } from "@/lib/storage";
import { filterVideos, isRegionBlocked } from "@/lib/unslop";
import type { AiChapter, AiVerdict, ChannelItem, VideoItem } from "@/types/youtube";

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
  const [error, setError] = useState<string | null>(null);
  const [showFullDesc, setShowFullDesc] = useState(false);

  const [startAtSeconds, setStartAtSeconds] = useState(0);

  const [aiLang, setAiLang] = useState<"english" | "hinglish" | "hindi">("english");
  const [aiTab, setAiTab] = useState<"summary" | "verdict" | "ask">("summary");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [summaryData, setSummaryData] = useState<{
    summary: string;
    takeaways: string[];
    chapters: AiChapter[];
  } | null>(null);
  const [verdictData, setVerdictData] = useState<AiVerdict | null>(null);
  const [questionInput, setQuestionInput] = useState("");
  const [qaAnswer, setQaAnswer] = useState<string | null>(null);

  const loadVideo = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    setStartAtSeconds(0);
    setSummaryData(null);
    setVerdictData(null);
    setQaAnswer(null);
    setAiError(null);

    try {
      const res = await apiFetch<VideoDetailResponse>(
        `/api/youtube/video?id=${encodeURIComponent(id)}`
      );
      setData(res);
      recordWatchHistory(res.video);
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : "Failed to load video.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadVideo();
  }, [loadVideo]);

  const runAiAnalyze = async (mode: "summary" | "verdict" | "ask", customQuestion?: string) => {
    if (!id) return;
    setAiTab(mode);
    setAiLoading(true);
    setAiError(null);

    try {
      const res = await apiFetch<{
        summary?: string;
        takeaways?: string[];
        chapters?: AiChapter[];
        verdict?: AiVerdict;
        answer?: string;
      }>("/api/ai/analyze", {
        method: "POST",
        body: JSON.stringify({
          videoId: id,
          mode,
          language: aiLang,
          question: customQuestion
        })
      });

      if (mode === "summary" && res.summary) {
        setSummaryData({
          summary: res.summary,
          takeaways: res.takeaways ?? [],
          chapters: res.chapters ?? []
        });
      } else if (mode === "verdict" && res.verdict) {
        setVerdictData(res.verdict);
      } else if (mode === "ask" && res.answer) {
        setQaAnswer(res.answer);
      }
    } catch (err) {
      setAiError(err instanceof ClientApiError ? err.message : "AI analysis failed.");
    } finally {
      setAiLoading(false);
    }
  };

  const relatedList = useMemo(() => {
    if (!data) return [];
    return filterVideos(data.relatedVideos ?? [], unslop, region.country, blockedIds);
  }, [data, unslop, region.country, blockedIds]);

  const channelList = useMemo(() => {
    if (!data) return [];
    return filterVideos(data.moreFromChannel ?? [], unslop, region.country, blockedIds);
  }, [data, unslop, region.country, blockedIds]);

  const activeSidebarVideos =
    sidebarTab === "related" && relatedList.length > 0 ? relatedList : channelList;

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="-mx-4 aspect-video animate-pulse bg-surface sm:mx-0 sm:rounded-xl" />
        <div className="h-8 w-2/3 animate-pulse rounded-lg bg-surface" />
      </div>
    );
  }

  if (error) {
    return <ApiErrorBanner message={error} onRetry={loadVideo} />;
  }

  if (!data) return null;

  const { video, channel } = data;
  const isSaved = savedIds.has(video.id);
  const isFollowing = followedIds.has(video.channelId);
  const geoBlocked = isRegionBlocked(video, region.country);
  const showSidebar = !unslop.focusMode && (relatedList.length > 0 || channelList.length > 0);

  return (
    <div className={`grid gap-6 ${showSidebar ? "lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_390px]" : "mx-auto max-w-5xl"}`}>
      <div className="space-y-4 min-w-0">
        {/* Edge-to-edge on small phones, rounded on sm+ */}
        <div className="relative -mx-4 aspect-video overflow-hidden bg-black sm:mx-0 sm:rounded-xl">
          {video.embeddable === false ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm font-medium text-ink">
                The uploader disabled third-party embedding for this video.
              </p>
              <a
                href={`https://www.youtube.com/watch?v=${video.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                <span>Open on YouTube</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          ) : (
            <iframe
              key={`${video.id}:${startAtSeconds}`}
              src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0${startAtSeconds > 0 ? `&start=${startAtSeconds}` : ""}`}
              title={video.title}
              className="h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          )}
        </div>

        {geoBlocked && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
            Uploader marked this video as restricted in {region.country}. If playback fails, it is
            geo-blocked by the rights holder.
          </div>
        )}

        {/* Title & Channel Action Bar */}
        <div className="space-y-3">
          <h1 className="text-base font-bold leading-snug text-white sm:text-xl">{video.title}</h1>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              {channel?.thumbnailUrl && (
                <Link href={`/channel/${video.channelId}`}>
                  <img
                    src={channel.thumbnailUrl}
                    alt={video.channelTitle}
                    className="h-10 w-10 rounded-full object-cover"
                  />
                </Link>
              )}
              <div className="min-w-0">
                <Link
                  href={`/channel/${video.channelId}`}
                  className="block truncate text-sm font-semibold text-white hover:text-ink"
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
                  className={`ml-auto inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition sm:ml-2 ${
                    isFollowing
                      ? "bg-elevated text-ink hover:bg-[#383838]"
                      : "bg-white text-black hover:bg-white/90"
                  }`}
                >
                  {isFollowing ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  <span>{isFollowing ? "Subscribed" : "Subscribe"}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar text-xs font-medium pb-1 sm:pb-0">
              {video.likeCount !== undefined && (
                <span className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-ink">
                  <ThumbsUp className="h-3.5 w-3.5" />
                  <span>{formatCompactNumber(video.likeCount)}</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => handleToggleWatchLater(video)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-ink transition hover:bg-[#383838]"
              >
                {isSaved ? (
                  <BookmarkCheck className="h-3.5 w-3.5 text-accent" />
                ) : (
                  <Bookmark className="h-3.5 w-3.5" />
                )}
                <span>{isSaved ? "Saved" : "Save"}</span>
              </button>

              {video.channelId && (
                <button
                  type="button"
                  onClick={() =>
                    handleBlockChannel({ id: video.channelId, title: video.channelTitle })
                  }
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-muted transition hover:bg-[#383838] hover:text-accent"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>Block</span>
                </button>
              )}

              <a
                href={`https://www.youtube.com/watch?v=${video.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-ink transition hover:bg-[#383838]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>YouTube</span>
              </a>
            </div>
          </div>
        </div>

        {/* Gemini AI Video Copilot */}
        <section className="rounded-xl border border-border bg-surface p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-white">AI Video Copilot</h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="AI response language"
                value={aiLang}
                onChange={(e) =>
                  setAiLang(e.target.value as "english" | "hinglish" | "hindi")
                }
                className="h-8 rounded-lg border border-border bg-canvas px-2.5 text-xs text-ink focus:outline-none"
              >
                <option value="english">English</option>
                <option value="hinglish">Hinglish</option>
                <option value="hindi">Hindi</option>
              </select>

              <button
                type="button"
                disabled={aiLoading}
                onClick={() => runAiAnalyze("summary")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-medium transition ${
                  aiTab === "summary" && summaryData
                    ? "bg-ink text-canvas"
                    : "bg-elevated text-ink hover:bg-[#383838]"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Summarize</span>
              </button>

              <button
                type="button"
                disabled={aiLoading}
                onClick={() => runAiAnalyze("verdict")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-medium transition ${
                  aiTab === "verdict" && verdictData
                    ? "bg-ink text-canvas"
                    : "bg-elevated text-ink hover:bg-[#383838]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Worth Watching?</span>
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (questionInput.trim()) runAiAnalyze("ask", questionInput.trim());
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="Ask AI about this video..."
              className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-canvas px-3 text-xs text-ink placeholder:text-muted focus:border-ink/40 focus:outline-none"
            />
            <button
              type="submit"
              disabled={aiLoading || !questionInput.trim()}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {aiLoading && aiTab === "ask" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Ask</span>
            </button>
          </form>

          {aiLoading && (
            <div className="flex items-center gap-2 text-xs text-muted py-2">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              <span>Gemini is analyzing this video...</span>
            </div>
          )}

          {aiError && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 break-words">
              {aiError}
            </p>
          )}

          {!aiLoading && aiTab === "summary" && summaryData && (
            <div className="space-y-3 border-t border-border pt-3 text-xs">
              <p className="leading-relaxed text-ink">{summaryData.summary}</p>
              {summaryData.takeaways.length > 0 && (
                <ul className="list-disc space-y-1 pl-4 text-muted">
                  {summaryData.takeaways.map((point, idx) => (
                    <li key={idx}>{point}</li>
                  ))}
                </ul>
              )}
              {summaryData.chapters.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-semibold text-muted">Jump to Chapter:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {summaryData.chapters.map((ch, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setStartAtSeconds(ch.seconds)}
                        className="rounded-lg border border-border bg-canvas px-2.5 py-1 text-left transition hover:border-accent hover:text-white"
                      >
                        <span className="font-mono font-semibold text-accent">{ch.time}</span>{" "}
                        <span className="text-ink">{ch.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {!aiLoading && aiTab === "verdict" && verdictData && (
            <div className="space-y-2 border-t border-border pt-3 text-xs">
              <span className="inline-block rounded-full bg-elevated px-3 py-1 font-semibold text-white">
                Verdict: {verdictData.rating}
              </span>
              <ul className="space-y-1.5 text-ink">
                <li>
                  <strong className="text-muted">Title Honesty:</strong>{" "}
                  {verdictData.deliversOnTitle}
                </li>
                <li>
                  <strong className="text-muted">Pacing &amp; Fluff:</strong>{" "}
                  {verdictData.pacingNote}
                </li>
                <li>
                  <strong className="text-muted">Best For:</strong> {verdictData.bestFor}
                </li>
              </ul>
            </div>
          )}

          {!aiLoading && aiTab === "ask" && qaAnswer && (
            <div className="border-t border-border pt-3 text-xs leading-relaxed text-ink whitespace-pre-wrap break-words">
              {qaAnswer}
            </div>
          )}
        </section>

        {/* Description Box */}
        <div className="rounded-xl bg-elevated p-3.5 text-xs text-ink space-y-1.5">
          <p className="font-semibold text-white">
            {video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : ""}
            {video.publishedAt ? ` • ${formatRelativeDate(video.publishedAt)}` : ""}
          </p>
          {video.description && (
            <div>
              <p className={`whitespace-pre-wrap break-words leading-relaxed ${showFullDesc ? "" : "line-clamp-3"}`}>
                {video.description}
              </p>
              <button
                type="button"
                onClick={() => setShowFullDesc((prev) => !prev)}
                className="mt-1.5 font-semibold text-white hover:underline"
              >
                {showFullDesc ? "Show less" : "...more"}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right Sidebar */}
      {unslop.focusMode ? (
        <div className="flex h-fit items-center justify-center gap-2 rounded-xl border border-border bg-surface p-4 text-xs text-muted">
          <EyeOff className="h-3.5 w-3.5" />
          <span>Focus Mode is on — Up Next hidden.</span>
        </div>
      ) : (
        showSidebar && (
          <aside className="space-y-3 min-w-0">
            <div className="flex items-center gap-2 text-xs">
              {relatedList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSidebarTab("related")}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    sidebarTab === "related"
                      ? "bg-ink text-canvas"
                      : "bg-elevated text-ink hover:bg-[#383838]"
                  }`}
                >
                  Related
                </button>
              )}
              {channelList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSidebarTab("channel")}
                  className={`truncate rounded-lg px-3 py-1.5 font-medium transition ${
                    sidebarTab === "channel" || relatedList.length === 0
                      ? "bg-ink text-canvas"
                      : "bg-elevated text-ink hover:bg-[#383838]"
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
                  className="group flex gap-2.5 rounded-xl p-1 transition hover:bg-surface"
                >
                  <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-surface sm:w-40">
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
                    <p className="line-clamp-2 text-xs font-semibold leading-snug text-ink group-hover:text-white">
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
