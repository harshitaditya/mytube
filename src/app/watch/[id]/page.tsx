"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  Gauge,
  HelpCircle,
  ListMusic,
  ListPlus,
  Loader2,
  Moon,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  ThumbsUp,
  Trash2,
  X,
  XCircle
} from "lucide-react";
import { ApiErrorBanner } from "@/components/ApiErrorBanner";
import { YouTubePlayer } from "@/components/YouTubePlayer";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import { formatCompactNumber, formatDuration, formatRelativeDate } from "@/lib/format";
import { recordWatchHistory } from "@/lib/storage";
import { filterVideos, isRegionBlocked } from "@/lib/unslop";
import type {
  AiChapter,
  AiQuizData,
  AiStudyNotes,
  AiVerdict,
  ChannelItem,
  VideoItem
} from "@/types/youtube";

type CopilotTab = "summary" | "verdict" | "notes" | "quiz" | "ask";

interface VideoDetailResponse {
  video: VideoItem;
  channel: ChannelItem | null;
  moreFromChannel: VideoItem[];
  relatedVideos: VideoItem[];
}

interface AnalyzeResponse {
  summary?: string;
  takeaways?: string[];
  chapters?: AiChapter[];
  verdict?: AiVerdict;
  answer?: string;
  notes?: AiStudyNotes;
  quiz?: AiQuizData;
  fromMetadataFallback?: boolean;
  quotaFallback?: boolean;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const SLEEP_MINUTES = [0, 15, 30, 45, 60] as const;
const AI_LOCAL_CACHE_KEY = "mytube_ai_cache_v1";

function formatCountdown(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function readClientAiCache(key: string): AnalyzeResponse | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AI_LOCAL_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, { ts: number; data: AnalyzeResponse }>;
    const hit = map[key];
    if (!hit) return null;
    if (Date.now() - hit.ts > 24 * 60 * 60 * 1000) return null;
    return hit.data;
  } catch {
    return null;
  }
}

function writeClientAiCache(key: string, data: AnalyzeResponse): void {
  if (typeof window === "undefined" || data.quotaFallback) return;
  try {
    const raw = window.localStorage.getItem(AI_LOCAL_CACHE_KEY);
    const map = raw
      ? (JSON.parse(raw) as Record<string, { ts: number; data: AnalyzeResponse }>)
      : {};
    const keys = Object.keys(map);
    if (keys.length >= 40) {
      keys.sort((a, b) => map[a].ts - map[b].ts);
      for (const old of keys.slice(0, keys.length - 39)) {
        delete map[old];
      }
    }
    map[key] = { ts: Date.now(), data };
    window.localStorage.setItem(AI_LOCAL_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function formatNotesMarkdown(notes: AiStudyNotes, videoTitle: string, videoId: string): string {
  const lines: string[] = [
    `# ${notes.title || videoTitle}`,
    "",
    `> Source: https://www.youtube.com/watch?v=${videoId}`,
    "",
    "## Overview",
    notes.overview,
    ""
  ];
  if (notes.keyConcepts.length > 0) {
    lines.push("## Key Concepts");
    for (const c of notes.keyConcepts) lines.push(`- ${c}`);
    lines.push("");
  }
  if (notes.sections.length > 0) {
    lines.push("## Detailed Study Sections");
    for (const sec of notes.sections) {
      lines.push(`### [${sec.time}] ${sec.heading}`);
      for (const b of sec.bullets) lines.push(`- ${b}`);
      lines.push("");
    }
  }
  if (notes.takeaways.length > 0) {
    lines.push("## Key Takeaways");
    for (const t of notes.takeaways) lines.push(`- ${t}`);
    lines.push("");
  }
  return lines.join("\n");
}

export default function WatchPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const {
    region,
    unslop,
    savedIds,
    queuedIds,
    playQueue,
    followedIds,
    blockedIds,
    handleToggleWatchLater,
    handleToggleQueue,
    handleRemoveFromQueue,
    handleMoveQueueItem,
    handleClearQueue,
    handleToggleFollow,
    handleBlockChannel
  } = useLibraryState();

  const [data, setData] = useState<VideoDetailResponse | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"related" | "channel" | "queue">("related");
  const [autoPlayQueue, setAutoPlayQueue] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showFullDesc, setShowFullDesc] = useState(false);

  // Player controls: Seek, Speed, Wake Lock, Sleep Timer
  const [seekRequest, setSeekRequest] = useState<{ seconds: number; nonce: number } | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [supportsWakeLock, setSupportsWakeLock] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  const [sleepSecondsLeft, setSleepSecondsLeft] = useState<number>(0);
  const [pauseTrigger, setPauseTrigger] = useState<number>(0);
  const [sleepNotice, setSleepNotice] = useState(false);

  // Copilot state
  const [aiLang, setAiLang] = useState<"english" | "hinglish" | "hindi">("english");
  const [aiTab, setAiTab] = useState<CopilotTab>("summary");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const [summaryData, setSummaryData] = useState<{
    summary: string;
    takeaways: string[];
    chapters: AiChapter[];
  } | null>(null);
  const [verdictData, setVerdictData] = useState<AiVerdict | null>(null);
  const [notesData, setNotesData] = useState<AiStudyNotes | null>(null);
  const [notesCopied, setNotesCopied] = useState(false);

  const [quizData, setQuizData] = useState<AiQuizData | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});

  const [questionInput, setQuestionInput] = useState("");
  const [qaAnswer, setQaAnswer] = useState<string | null>(null);

  const jumpToSeconds = (seconds: number) => {
    setSeekRequest({ seconds, nonce: Date.now() });
  };

  // Screen Wake Lock detection & lifecycle
  useEffect(() => {
    if (typeof navigator === "undefined") return;
    setSupportsWakeLock("wakeLock" in navigator);
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
    };

    const requestLock = async () => {
      if (!wakeLockActive || !nav.wakeLock) return;
      try {
        const sentinel = await nav.wakeLock.request("screen");
        wakeLockRef.current = sentinel;
      } catch {
        setWakeLockActive(false);
      }
    };

    const releaseLock = async () => {
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // Ignore release failure
        }
      }
      wakeLockRef.current = null;
    };

    if (wakeLockActive) {
      requestLock();
    } else {
      releaseLock();
    }

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && wakeLockActive) {
        requestLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      releaseLock();
    };
  }, [wakeLockActive]);

  // Sleep Timer countdown
  useEffect(() => {
    if (sleepSecondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSleepSecondsLeft((prev) => {
        if (prev <= 1) {
          setPauseTrigger((n) => n + 1);
          setSleepNotice(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [sleepSecondsLeft]);

  const loadVideo = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    setSeekRequest(null);
    setSummaryData(null);
    setVerdictData(null);
    setNotesData(null);
    setQuizData(null);
    setQuizAnswers({});
    setQaAnswer(null);
    setAiError(null);
    setAiNotice(null);
    setSleepNotice(false);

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

  const handleVideoEnded = useCallback(() => {
    if (!autoPlayQueue || playQueue.length === 0) return;
    const currentIdx = playQueue.findIndex((item) => item.id === id);
    let nextVideo: VideoItem | undefined;
    if (currentIdx >= 0) {
      nextVideo = playQueue[currentIdx + 1];
      handleRemoveFromQueue(id);
    } else {
      nextVideo = playQueue[0];
    }
    if (nextVideo) {
      router.push(`/watch/${nextVideo.id}`);
    }
  }, [autoPlayQueue, playQueue, id, handleRemoveFromQueue, router]);

  const applyAiResult = (mode: CopilotTab, res: AnalyzeResponse) => {
    if (res.quotaFallback) {
      setAiNotice(
        "Free Tier AI daily quota is cooling down — generated instant results from official YouTube chapters & metadata."
      );
    } else if (res.fromMetadataFallback) {
      setAiNotice("Generated from official video metadata & description.");
    } else {
      setAiNotice(null);
    }

    if (mode === "summary" && res.summary) {
      setSummaryData({
        summary: res.summary,
        takeaways: res.takeaways ?? [],
        chapters: res.chapters ?? []
      });
    } else if (mode === "verdict" && res.verdict) {
      setVerdictData(res.verdict);
    } else if (mode === "notes" && res.notes) {
      setNotesData(res.notes);
    } else if (mode === "quiz" && res.quiz) {
      setQuizData(res.quiz);
      setQuizAnswers({});
    } else if (mode === "ask" && res.answer) {
      setQaAnswer(res.answer);
    }
  };

  const runAiAnalyze = async (mode: CopilotTab, customQuestion?: string) => {
    if (!id) return;
    setAiTab(mode);
    setAiError(null);

    const cacheKey = mode !== "ask" ? `${mode}:${id}:${aiLang}` : "";
    if (cacheKey) {
      const cached = readClientAiCache(cacheKey);
      if (cached) {
        applyAiResult(mode, cached);
        return;
      }
    }

    setAiLoading(true);
    setAiNotice(null);

    try {
      const res = await apiFetch<AnalyzeResponse>("/api/ai/analyze", {
        method: "POST",
        body: JSON.stringify({
          videoId: id,
          mode,
          language: aiLang,
          question: customQuestion
        })
      });

      if (cacheKey) writeClientAiCache(cacheKey, res);
      applyAiResult(mode, res);
    } catch (err) {
      setAiError(err instanceof ClientApiError ? err.message : "AI analysis failed.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleCopyNotes = async () => {
    if (!notesData || !data) return;
    const md = formatNotesMarkdown(notesData, data.video.title, data.video.id);
    try {
      await navigator.clipboard.writeText(md);
      setNotesCopied(true);
      setTimeout(() => setNotesCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadNotes = () => {
    if (!notesData || !data) return;
    const md = formatNotesMarkdown(notesData, data.video.title, data.video.id);
    const safeSlug = (notesData.title || data.video.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeSlug || "mytube"}-notes.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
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

  const quizScore = useMemo(() => {
    if (!quizData) return { answered: 0, correct: 0, total: 0 };
    let answered = 0;
    let correct = 0;
    quizData.questions.forEach((q, idx) => {
      if (quizAnswers[idx] !== undefined) {
        answered += 1;
        if (quizAnswers[idx] === q.correctIndex) correct += 1;
      }
    });
    return { answered, correct, total: quizData.questions.length };
  }, [quizData, quizAnswers]);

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
  const isQueued = queuedIds.has(video.id);
  const isFollowing = followedIds.has(video.channelId);
  const geoBlocked = isRegionBlocked(video, region.country);
  const showSidebar =
    !unslop.focusMode &&
    (relatedList.length > 0 || channelList.length > 0 || playQueue.length > 0);

  return (
    <div
      className={`grid gap-6 ${
        showSidebar ? "lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_390px]" : "mx-auto max-w-5xl"
      }`}
    >
      <div className="space-y-4 min-w-0">
        {/* Video Player (YT IFrame API with privacy-enhanced host) */}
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
            <YouTubePlayer
              videoId={video.id}
              title={video.title}
              channelTitle={video.channelTitle}
              thumbnailUrl={video.thumbnailUrl}
              playbackRate={playbackRate}
              seekRequest={seekRequest}
              pauseTrigger={pauseTrigger}
              onEnded={handleVideoEnded}
            />
          )}
        </div>

        {/* Premium Player Controls: Speed + Keep Screen On + Sleep Timer */}
        {video.embeddable !== false && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface/80 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted mr-1">
                <Gauge className="h-3.5 w-3.5" />
                <span>Speed</span>
              </span>
              {SPEED_OPTIONS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setPlaybackRate(rate)}
                  className={`h-7 rounded-md px-2 text-[11px] font-semibold transition active:scale-95 ${
                    playbackRate === rate
                      ? "bg-white text-black"
                      : "bg-elevated text-ink hover:bg-[#383838]"
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {supportsWakeLock && (
                <button
                  type="button"
                  onClick={() => setWakeLockActive((prev) => !prev)}
                  title="Prevent phone or laptop screen from sleeping during playback"
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition active:scale-95 ${
                    wakeLockActive
                      ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                      : "border-border bg-elevated text-ink hover:bg-[#383838]"
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>{wakeLockActive ? "Screen Awake: ON" : "Keep Screen On"}</span>
                </button>
              )}

              <label className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-elevated px-2.5 text-[11px] font-medium text-ink">
                <Moon className="h-3.5 w-3.5 text-muted" />
                <select
                  aria-label="Sleep timer"
                  value={sleepSecondsLeft > 0 ? "custom" : "0"}
                  onChange={(e) => {
                    const mins = Number(e.target.value);
                    setSleepNotice(false);
                    setSleepSecondsLeft(Number.isFinite(mins) && mins > 0 ? mins * 60 : 0);
                  }}
                  className="bg-transparent text-[11px] font-medium text-ink focus:outline-none"
                >
                  {sleepSecondsLeft > 0 && (
                    <option value="custom" className="bg-menu text-ink">
                      Sleep in {formatCountdown(sleepSecondsLeft)}
                    </option>
                  )}
                  {SLEEP_MINUTES.map((m) => (
                    <option key={m} value={String(m)} className="bg-menu text-ink">
                      {m === 0 ? "Sleep: Off" : `Sleep ${m}m`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}

        {sleepNotice && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-elevated px-3.5 py-2 text-xs text-ink">
            <span>Sleep timer ended and paused playback.</span>
            <button
              type="button"
              onClick={() => setSleepNotice(false)}
              className="text-muted hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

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
                  className={`ml-auto inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition active:scale-95 sm:ml-2 ${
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
                onClick={() => handleToggleQueue(video)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-ink transition active:scale-95 hover:bg-[#383838]"
              >
                {isQueued ? (
                  <Check className="h-3.5 w-3.5 text-accent" />
                ) : (
                  <ListPlus className="h-3.5 w-3.5" />
                )}
                <span>{isQueued ? "Queued" : "Queue"}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleWatchLater(video)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-ink transition active:scale-95 hover:bg-[#383838]"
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
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-muted transition active:scale-95 hover:bg-[#383838] hover:text-accent"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>Block</span>
                </button>
              )}

              <a
                href={`https://www.youtube.com/watch?v=${video.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3.5 text-ink transition active:scale-95 hover:bg-[#383838]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>YouTube</span>
              </a>
            </div>
          </div>
        </div>

        {/* Gemini AI Video Copilot (Summary, Verdict, Study Notes, Quiz Me, Ask) */}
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
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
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
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
                  aiTab === "verdict" && verdictData
                    ? "bg-ink text-canvas"
                    : "bg-elevated text-ink hover:bg-[#383838]"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Worth Watching?</span>
              </button>

              <button
                type="button"
                disabled={aiLoading}
                onClick={() => runAiAnalyze("notes")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
                  aiTab === "notes" && notesData
                    ? "bg-ink text-canvas"
                    : "bg-elevated text-ink hover:bg-[#383838]"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Study Notes</span>
              </button>

              <button
                type="button"
                disabled={aiLoading}
                onClick={() => runAiAnalyze("quiz")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
                  aiTab === "quiz" && quizData
                    ? "bg-ink text-canvas"
                    : "bg-elevated text-ink hover:bg-[#383838]"
                }`}
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>Quiz Me</span>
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
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-medium text-white transition active:scale-95 hover:opacity-90 disabled:opacity-50"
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

          {!aiLoading && aiNotice && (
            <p className="rounded-lg border border-border bg-canvas/70 px-3 py-1.5 text-[11px] text-muted">
              {aiNotice}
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
                        onClick={() => jumpToSeconds(ch.seconds)}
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

          {!aiLoading && aiTab === "notes" && notesData && (
            <div className="space-y-3 border-t border-border pt-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">{notesData.title}</h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyNotes}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 text-[11px] font-medium text-ink hover:border-ink/40"
                  >
                    {notesCopied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy Markdown</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadNotes}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 text-[11px] font-medium text-ink hover:border-ink/40"
                  >
                    <Download className="h-3 w-3" />
                    <span>Export .md</span>
                  </button>
                </div>
              </div>

              <p className="leading-relaxed text-ink">{notesData.overview}</p>

              {notesData.keyConcepts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {notesData.keyConcepts.map((concept, idx) => (
                    <span
                      key={idx}
                      className="rounded-full border border-border bg-elevated px-2.5 py-0.5 text-[11px] font-medium text-ink"
                    >
                      {concept}
                    </span>
                  ))}
                </div>
              )}

              {notesData.sections.length > 0 && (
                <div className="space-y-2.5">
                  {notesData.sections.map((sec, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-border bg-canvas/60 p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => jumpToSeconds(sec.seconds)}
                          className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent hover:bg-accent/25"
                        >
                          {sec.time}
                        </button>
                        <span className="font-semibold text-white">{sec.heading}</span>
                      </div>
                      {sec.bullets.length > 0 && (
                        <ul className="list-disc space-y-1 pl-4 text-muted">
                          {sec.bullets.map((b, bIdx) => (
                            <li key={bIdx}>{b}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {notesData.takeaways.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-muted">Key Takeaways:</p>
                  <ul className="list-disc space-y-1 pl-4 text-ink">
                    {notesData.takeaways.map((t, idx) => (
                      <li key={idx}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {!aiLoading && aiTab === "quiz" && quizData && (
            <div className="space-y-3 border-t border-border pt-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">{quizData.quizTitle}</h3>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-elevated px-2.5 py-1 font-semibold text-white">
                    Score: {quizScore.correct} / {quizScore.total}
                  </span>
                  {quizScore.answered > 0 && (
                    <button
                      type="button"
                      onClick={() => setQuizAnswers({})}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 text-[11px] font-medium text-ink hover:border-ink/40"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Retake</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {quizData.questions.map((q, qIdx) => {
                  const chosen = quizAnswers[qIdx];
                  const hasAnswered = chosen !== undefined;
                  return (
                    <div
                      key={qIdx}
                      className="rounded-lg border border-border bg-canvas/60 p-3 space-y-2"
                    >
                      <p className="font-semibold text-white">
                        {qIdx + 1}. {q.question}
                      </p>
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {q.options.map((opt, oIdx) => {
                          const isSelected = chosen === oIdx;
                          const isCorrectOpt = q.correctIndex === oIdx;
                          let style =
                            "border-border bg-elevated/60 text-ink hover:bg-elevated";
                          if (hasAnswered) {
                            if (isCorrectOpt) {
                              style =
                                "border-emerald-500/60 bg-emerald-500/15 text-emerald-200";
                            } else if (isSelected) {
                              style = "border-rose-500/60 bg-rose-500/15 text-rose-200";
                            } else {
                              style = "border-border/50 bg-canvas text-muted opacity-70";
                            }
                          }
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={hasAnswered}
                              onClick={() =>
                                setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))
                              }
                              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${style}`}
                            >
                              <span>{opt}</span>
                              {hasAnswered && isCorrectOpt && (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                              )}
                              {hasAnswered && isSelected && !isCorrectOpt && (
                                <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {hasAnswered && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted">
                          <span>{q.explanation}</span>
                          {q.time && q.seconds !== undefined && (
                            <button
                              type="button"
                              onClick={() => jumpToSeconds(q.seconds!)}
                              className="shrink-0 rounded bg-accent/15 px-2 py-0.5 font-mono font-semibold text-accent hover:bg-accent/25"
                            >
                              Review {q.time}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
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
              <p
                className={`whitespace-pre-wrap break-words leading-relaxed ${
                  showFullDesc ? "" : "line-clamp-3"
                }`}
              >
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

      {/* Right Sidebar: Related, Channel & Play Queue */}
      {unslop.focusMode ? (
        <div className="flex h-fit items-center justify-center gap-2 rounded-xl border border-border bg-surface p-4 text-xs text-muted">
          <EyeOff className="h-3.5 w-3.5" />
          <span>Focus Mode is on — Up Next hidden.</span>
        </div>
      ) : (
        showSidebar && (
          <aside className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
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
                  className={`max-w-[140px] truncate rounded-lg px-3 py-1.5 font-medium transition ${
                    sidebarTab === "channel" || (relatedList.length === 0 && sidebarTab !== "queue")
                      ? "bg-ink text-canvas"
                      : "bg-elevated text-ink hover:bg-[#383838]"
                  }`}
                >
                  From {video.channelTitle}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSidebarTab("queue")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  sidebarTab === "queue"
                    ? "bg-ink text-canvas"
                    : "bg-elevated text-ink hover:bg-[#383838]"
                }`}
              >
                <ListMusic className="h-3.5 w-3.5" />
                <span>Queue ({playQueue.length})</span>
              </button>
            </div>

            {sidebarTab === "queue" ? (
              <div className="rounded-xl border border-border bg-surface p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-ink">
                    <input
                      type="checkbox"
                      checked={autoPlayQueue}
                      onChange={() => setAutoPlayQueue((prev) => !prev)}
                      className="h-3.5 w-3.5 accent-accent"
                    />
                    <span>Auto-play next</span>
                  </label>
                  {playQueue.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearQueue}
                      className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-accent"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {playQueue.length === 0 ? (
                  <p className="py-4 text-center text-muted">
                    Queue is empty. Tap <strong>+ Queue</strong> on any video card to build an
                    auto-play playlist.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {playQueue.map((item, idx) => (
                      <div
                        key={item.id}
                        className={`flex items-center gap-2 rounded-lg border p-1.5 ${
                          item.id === video.id
                            ? "border-accent/50 bg-accent/10"
                            : "border-border bg-canvas/60"
                        }`}
                      >
                        <Link
                          href={`/watch/${item.id}`}
                          className="relative aspect-video w-24 shrink-0 overflow-hidden rounded bg-surface"
                        >
                          {item.thumbnailUrl && (
                            <img
                              src={item.thumbnailUrl}
                              alt={item.title}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </Link>
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/watch/${item.id}`}
                            className="line-clamp-2 text-[11px] font-semibold text-ink hover:text-white"
                          >
                            {item.title}
                          </Link>
                          <p className="truncate text-[10px] text-muted">{item.channelTitle}</p>
                        </div>
                        <div className="flex shrink-0 flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            aria-label="Move up"
                            onClick={() => handleMoveQueueItem(idx, idx - 1)}
                            className="rounded p-0.5 text-muted hover:bg-elevated hover:text-ink disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === playQueue.length - 1}
                            aria-label="Move down"
                            onClick={() => handleMoveQueueItem(idx, idx + 1)}
                            className="rounded p-0.5 text-muted hover:bg-elevated hover:text-ink disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            aria-label="Remove from queue"
                            onClick={() => handleRemoveFromQueue(item.id)}
                            className="rounded p-0.5 text-muted hover:bg-elevated hover:text-accent"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeSidebarVideos.map((item) => {
                  const inQueue = queuedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className="group flex items-start gap-2.5 rounded-xl p-1 transition hover:bg-surface"
                    >
                      <Link
                        href={`/watch/${item.id}`}
                        className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-surface sm:w-40"
                      >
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
                      </Link>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/watch/${item.id}`}
                          className="line-clamp-2 text-xs font-semibold leading-snug text-ink group-hover:text-white"
                        >
                          {item.title}
                        </Link>
                        <p className="mt-1 truncate text-[11px] text-muted">{item.channelTitle}</p>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p className="truncate text-[11px] text-muted">
                            {item.viewCount !== undefined
                              ? `${formatCompactNumber(item.viewCount)} views`
                              : ""}
                            {item.publishedAt ? ` • ${formatRelativeDate(item.publishedAt)}` : ""}
                          </p>
                          <button
                            type="button"
                            title={inQueue ? "Queued" : "Add to Queue"}
                            onClick={() => handleToggleQueue(item)}
                            className="shrink-0 rounded p-1 text-muted hover:bg-elevated hover:text-ink"
                          >
                            {inQueue ? (
                              <Check className="h-3.5 w-3.5 text-accent" />
                            ) : (
                              <ListPlus className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )
      )}
    </div>
  );
}
