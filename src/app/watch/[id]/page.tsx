"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  GitBranch,
  HelpCircle,
  ListMusic,
  ListPlus,
  Loader2,
  MessageSquare,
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
import { MermaidDiagram } from "@/components/MermaidDiagram";
import { YouTubePlayer } from "@/components/YouTubePlayer";
import { useLibraryState } from "@/hooks/useLibraryState";
import { apiFetch, ClientApiError } from "@/lib/client-api";
import { formatCompactNumber, formatDuration, formatRelativeDate } from "@/lib/format";
import { recordWatchHistory } from "@/lib/storage";
import { filterVideos, isRegionBlocked } from "@/lib/unslop";
import type {
  AiChapter,
  AiChatTurn,
  AiCitedMoment,
  AiQuizData,
  AiStructuredAnswer,
  AiStructuredPoint,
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
  structuredAnswer?: AiStructuredAnswer;
  notes?: AiStudyNotes;
  quiz?: AiQuizData;
  interactionId?: string;
  modelUsed?: string;
  fromMetadataFallback?: boolean;
  quotaFallback?: boolean;
}

interface StoredNotebookThread {
  ts: number;
  interactionId?: string;
  modelUsed?: string;
  turns: AiChatTurn[];
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const SLEEP_MINUTES = [0, 15, 30, 45, 60] as const;
const AI_LOCAL_CACHE_KEY = "mytube_ai_cache_v1";
const NOTEBOOK_CHAT_STORAGE_KEY = "mytube_notebook_chat_v1";

const STARTER_PROMPTS = [
  "Summarize every key topic with timestamps",
  "Create a visual flow diagram of key steps",
  "List all tools, links, steps & code shown",
  "Any important notes in description or comments?"
] as const;

function formatCountdown(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function parseTimestampTokenToSeconds(token: string): number | null {
  const cleaned = token.replace(/^\[|\]$/g, "").trim();
  const parts = cleaned.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isInteger(n) || n < 0)) return null;
  if (parts.length === 2) {
    const [m, s] = parts;
    if (s > 59 || m > 599) return null;
    return m * 60 + s;
  }
  if (parts.length === 3) {
    const [h, m, s] = parts;
    if (h > 24 || m > 59 || s > 59) return null;
    return h * 3600 + m * 60 + s;
  }
  return null;
}

function renderTimestampSegments(
  text: string,
  onJump: (seconds: number) => void,
  keyPrefix: string
): React.ReactNode {
  const splitRegex = /(\[?(?:\d{1,2}:)?\d{1,2}:\d{2}\]?)/g;
  const parts = text.split(splitRegex);
  return parts.map((part, idx) => {
    const seconds = parseTimestampTokenToSeconds(part);
    if (seconds !== null) {
      const displayTime = part.replace(/^\[|\]$/g, "");
      return (
        <button
          key={`${keyPrefix}-ts-${idx}`}
          type="button"
          onClick={() => onJump(seconds)}
          title={`Jump to ${displayTime}`}
          className="mx-0.5 inline-flex items-center gap-0.5 rounded bg-accent/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent transition hover:bg-accent/35"
        >
          <span>▶</span>
          <span>{displayTime}</span>
        </button>
      );
    }
    return <Fragment key={`${keyPrefix}-txt-${idx}`}>{part}</Fragment>;
  });
}

function renderCitedText(
  text: string,
  onJump: (seconds: number) => void
): React.ReactNode {
  const boldParts = text.split(/(\*\*[^*\n]{1,140}\*\*)/g);
  return boldParts.map((segment, bIdx) => {
    if (segment.startsWith("**") && segment.endsWith("**") && segment.length > 4) {
      const inner = segment.slice(2, -2);
      return (
        <strong key={`b-${bIdx}`} className="font-semibold text-white">
          {renderTimestampSegments(inner, onJump, `b-${bIdx}`)}
        </strong>
      );
    }
    return <Fragment key={`p-${bIdx}`}>{renderTimestampSegments(segment, onJump, `p-${bIdx}`)}</Fragment>;
  });
}

function structureLegacyProseTurn(turn: AiChatTurn): AiStructuredAnswer {
  if (turn.structured) return turn.structured;

  const cleaned = turn.content
    .replace(/\(Note:\s*Based on video description[\s\S]*?\)\s*$/i, "")
    .trim();
  const lines = cleaned
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const points: AiStructuredPoint[] = [];
  const paragraphs: string[] = [];
  const citedMap = new Map<string, AiCitedMoment>();

  const collectMoments = (line: string, seed: string): { time?: string; seconds?: number } => {
    const tokens = line.match(/\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b/g) ?? [];
    let first: { time: string; seconds: number } | null = null;
    for (const tok of tokens) {
      const secs = parseTimestampTokenToSeconds(tok);
      if (secs === null) continue;
      if (!first) first = { time: tok, seconds: secs };
      if (!citedMap.has(tok) && citedMap.size < 6) {
        const label = seed
          .replace(/\*\*/g, "")
          .replace(/\[?(?:\d{1,2}:)?\d{1,2}:\d{2}(?:,\s*(?:\d{1,2}:)?\d{1,2}:\d{2})*\]?/g, "")
          .replace(/[:\-–|•]+$/g, "")
          .trim()
          .slice(0, 48);
        citedMap.set(tok, {
          time: tok,
          seconds: secs,
          label: label || `Moment at ${tok}`
        });
      }
    }
    return first ? { time: first.time, seconds: first.seconds } : {};
  };

  for (const line of lines) {
    if (/^(?:[-*•]|\d+\.)\s+/.test(line)) {
      const body = line.replace(/^(?:[-*•]|\d+\.)\s+/, "").trim();
      const m = /^\*\*([^*]+?)\*\*[:\-\s]*(.*)$/.exec(body);
      const ts = collectMoments(body, m ? m[1] : body);
      if (m) {
        points.push({
          lead: m[1].replace(/:$/, "").trim(),
          detail: (m[2] || m[1]).replace(/\*\*/g, "").trim(),
          ...(ts.time ? { time: ts.time, seconds: ts.seconds } : {})
        });
      } else {
        points.push({
          detail: body.replace(/\*\*/g, "").trim(),
          ...(ts.time ? { time: ts.time, seconds: ts.seconds } : {})
        });
      }
    } else {
      collectMoments(line, line);
      paragraphs.push(line.replace(/\*\*/g, ""));
    }
  }

  return {
    directAnswer: paragraphs[0] || points[0]?.detail || cleaned,
    sourceLabel: turn.quotaFallback
      ? "Instant Metadata & Comments Fallback"
      : turn.fromMetadataFallback
        ? "Description & Top Comments"
        : "Video + Audio + Top Comments",
    sections:
      points.length > 0
        ? [{ title: "Key Points", points }]
        : paragraphs.length > 1
          ? [
              {
                title: "Details",
                points: paragraphs.slice(1).map((p) => ({ detail: p }))
              }
            ]
          : [],
    citedMoments: Array.from(citedMap.values()),
    ...(turn.fromMetadataFallback
      ? { notMentioned: "Based on video description & top comments." }
      : {}),
    followUps: []
  };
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

function readNotebookThread(key: string): StoredNotebookThread | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(NOTEBOOK_CHAT_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, StoredNotebookThread>;
    const thread = map[key];
    if (!thread) return null;
    if (Date.now() - thread.ts > 7 * 24 * 60 * 60 * 1000) return null;
    return thread;
  } catch {
    return null;
  }
}

function writeNotebookThread(key: string, thread: StoredNotebookThread | null): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(NOTEBOOK_CHAT_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, StoredNotebookThread>) : {};
    if (!thread || thread.turns.length === 0) {
      delete map[key];
    } else {
      const keys = Object.keys(map);
      if (keys.length >= 25) {
        keys.sort((a, b) => map[a].ts - map[b].ts);
        for (const old of keys.slice(0, keys.length - 24)) {
          delete map[old];
        }
      }
      map[key] = thread;
    }
    window.localStorage.setItem(NOTEBOOK_CHAT_STORAGE_KEY, JSON.stringify(map));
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

function formatTurnMarkdown(turn: AiChatTurn): string {
  if (turn.role === "user") return `**You:** ${turn.content}`;
  const sa = turn.structured;
  if (!sa) return `**Notebook Copilot:** ${turn.content}`;
  const lines: string[] = [`**Notebook Copilot — Direct Answer:** ${sa.directAnswer}`];
  if (sa.diagram) {
    lines.push(`\n#### Diagram: ${sa.diagram.title}`);
    lines.push("```mermaid");
    lines.push(sa.diagram.mermaid);
    lines.push("```");
  }
  for (const sec of sa.sections) {
    lines.push(`\n#### ${sec.title}${sec.time ? ` [${sec.time}]` : ""}`);
    for (const pt of sec.points) {
      const lead = pt.lead ? `**${pt.lead}:** ` : "";
      const time = pt.time ? ` [${pt.time}]` : "";
      lines.push(`- ${lead}${pt.detail}${time}`);
    }
    if (sec.codeOrQuote) {
      lines.push(`> \`${sec.codeOrQuote}\``);
    }
  }
  if (sa.citedMoments.length > 0) {
    lines.push(
      `\n**Cited Moments:** ${sa.citedMoments.map((m) => `[${m.time}] ${m.label}`).join(" • ")}`
    );
  }
  if (sa.notMentioned) {
    lines.push(`\n*Note: ${sa.notMentioned}*`);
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
  const [aiTab, setAiTab] = useState<CopilotTab>("ask");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiSourceMode, setAiSourceMode] = useState<"live" | "metadata" | "quota">("live");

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

  // Notebook Chat state
  const [questionInput, setQuestionInput] = useState("");
  const [chatTurns, setChatTurns] = useState<AiChatTurn[]>([]);
  const [interactionId, setInteractionId] = useState<string | undefined>(undefined);
  const [modelUsed, setModelUsed] = useState<string | undefined>(undefined);
  const [chatCopied, setChatCopied] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const jumpToSeconds = (seconds: number) => {
    setSeekRequest({ seconds, nonce: Date.now() });
  };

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

  useEffect(() => {
    if (!id) return;
    const saved = readNotebookThread(`${id}:${aiLang}`);
    if (saved) {
      setChatTurns(saved.turns);
      setInteractionId(saved.interactionId);
      setModelUsed(saved.modelUsed);
      const lastAssistant = [...saved.turns].reverse().find((t) => t.role === "assistant");
      if (lastAssistant?.quotaFallback) {
        setAiSourceMode("quota");
      } else if (lastAssistant?.fromMetadataFallback) {
        setAiSourceMode("metadata");
      } else {
        setAiSourceMode("live");
      }
    } else {
      setChatTurns([]);
      setInteractionId(undefined);
      setModelUsed(undefined);
      setAiSourceMode("live");
    }
  }, [id, aiLang]);

  useEffect(() => {
    if (aiTab === "ask" && chatTurns.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [chatTurns, aiTab]);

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
    setAiError(null);
    setAiNotice(null);
    setAiSourceMode("live");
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
      setAiSourceMode("quota");
      setAiNotice(
        "Live AI stream cooled down or exceeded the time budget — showing structured results from official YouTube chapters, description & comments."
      );
    } else if (res.fromMetadataFallback) {
      setAiSourceMode("metadata");
      setAiNotice("Grounded using official video description & top comments.");
    } else {
      setAiSourceMode("live");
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
    }
  };

  const runAiAnalyze = async (mode: CopilotTab, customQuestion?: string) => {
    if (!id) return;
    setAiTab(mode);
    setAiError(null);

    if (mode === "ask") {
      const q = customQuestion?.trim();
      if (!q) return;

      const userTurn: AiChatTurn = {
        id: `u_${Date.now()}`,
        role: "user",
        content: q,
        createdAt: new Date().toISOString()
      };
      const priorTurns = chatTurns.slice(-8);
      const nextTurnsWithUser = [...chatTurns, userTurn];
      setChatTurns(nextTurnsWithUser);
      setQuestionInput("");
      setAiLoading(true);
      setAiNotice(null);

      try {
        const res = await apiFetch<AnalyzeResponse>("/api/ai/analyze", {
          method: "POST",
          body: JSON.stringify({
            videoId: id,
            mode: "ask",
            language: aiLang,
            question: q,
            previousInteractionId: interactionId,
            modelUsed,
            history: priorTurns.map((t) => ({ role: t.role, content: t.content }))
          })
        });

        const assistantTurn: AiChatTurn = {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: res.answer || res.structuredAnswer?.directAnswer || "No answer returned.",
          structured: res.structuredAnswer,
          createdAt: new Date().toISOString(),
          fromMetadataFallback: res.fromMetadataFallback,
          quotaFallback: res.quotaFallback
        };

        const finalTurns = [...nextTurnsWithUser, assistantTurn];
        const nextInteractionId = res.quotaFallback ? interactionId : res.interactionId || interactionId;
        const nextModelUsed = res.quotaFallback ? modelUsed : res.modelUsed || modelUsed;

        setChatTurns(finalTurns);
        setInteractionId(nextInteractionId);
        setModelUsed(nextModelUsed);

        writeNotebookThread(`${id}:${aiLang}`, {
          ts: Date.now(),
          interactionId: nextInteractionId,
          modelUsed: nextModelUsed,
          turns: finalTurns.slice(-24)
        });
        applyAiResult("ask", res);
      } catch (err) {
        setChatTurns(chatTurns);
        setAiError(err instanceof ClientApiError ? err.message : "AI analysis failed.");
      } finally {
        setAiLoading(false);
      }
      return;
    }

    const cacheKey = `${mode}:${id}:${aiLang}`;
    const cached = readClientAiCache(cacheKey);
    if (cached) {
      applyAiResult(mode, cached);
      return;
    }

    setAiLoading(true);
    setAiNotice(null);

    try {
      const res = await apiFetch<AnalyzeResponse>("/api/ai/analyze", {
        method: "POST",
        body: JSON.stringify({
          videoId: id,
          mode,
          language: aiLang
        })
      });

      writeClientAiCache(cacheKey, res);
      applyAiResult(mode, res);
    } catch (err) {
      setAiError(err instanceof ClientApiError ? err.message : "AI analysis failed.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleClearNotebookChat = () => {
    if (!id) return;
    setChatTurns([]);
    setInteractionId(undefined);
    setModelUsed(undefined);
    setAiError(null);
    setAiNotice(null);
    setAiSourceMode("live");
    writeNotebookThread(`${id}:${aiLang}`, null);
  };

  const handleCopyNotebookChat = async () => {
    if (chatTurns.length === 0 || !data) return;
    const text = [
      `# MyTube Notebook Chat — ${data.video.title}`,
      `https://www.youtube.com/watch?v=${data.video.id}`,
      "",
      ...chatTurns.map((t) => formatTurnMarkdown(t) + "\n")
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setChatCopied(true);
      setTimeout(() => setChatCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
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

  const latestAssistantTurnId = useMemo(() => {
    for (let i = chatTurns.length - 1; i >= 0; i--) {
      if (chatTurns[i].role === "assistant") return chatTurns[i].id;
    }
    return null;
  }, [chatTurns]);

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

        {/* Structured AI Video Notebook Copilot */}
        <section className="rounded-2xl border border-border bg-surface p-3.5 sm:p-4 space-y-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-white sm:text-base">
                    AI Video Notebook Copilot
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      aiSourceMode === "live"
                        ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                        : "border-amber-500/35 bg-amber-500/10 text-amber-200"
                    }`}
                  >
                    <span>●</span>
                    <span>
                      {aiSourceMode === "quota"
                        ? "Fallback: Description & Comments"
                        : aiSourceMode === "metadata"
                          ? "Grounded: Description & Comments"
                          : "Grounded: Video + Audio + Comments"}
                    </span>
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-muted">
                  Structured answers, flow diagrams, key quotes &amp; clickable timeline evidence
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="AI response language"
                value={aiLang}
                onChange={(e) =>
                  setAiLang(e.target.value as "english" | "hinglish" | "hindi")
                }
                className="h-8 rounded-lg border border-border bg-canvas px-2.5 text-xs font-medium text-ink focus:outline-none"
              >
                <option value="english">English</option>
                <option value="hinglish">Hinglish</option>
                <option value="hindi">Hindi</option>
              </select>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => setAiTab("ask")}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
                    aiTab === "ask"
                      ? "bg-ink text-canvas"
                      : "bg-elevated text-ink hover:bg-[#383838]"
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>
                    Notebook Chat{chatTurns.length > 0 ? ` (${Math.ceil(chatTurns.length / 2)})` : ""}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() =>
                    runAiAnalyze(
                      "ask",
                      "Create a clear visual flow diagram showing the main workflow, steps, and key timestamps in this video."
                    )
                  }
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-elevated px-3 font-medium text-ink transition active:scale-95 hover:bg-[#383838] disabled:opacity-50"
                >
                  <GitBranch className="h-3.5 w-3.5 text-accent" />
                  <span>Flow Diagram</span>
                </button>

                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => runAiAnalyze("summary")}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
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
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
                    aiTab === "verdict" && verdictData
                      ? "bg-ink text-canvas"
                      : "bg-elevated text-ink hover:bg-[#383838]"
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Verdict</span>
                </button>

                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => runAiAnalyze("notes")}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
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
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium transition active:scale-95 ${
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
              placeholder={
                chatTurns.length > 0
                  ? "Ask a follow-up question or say 'create flow diagram'..."
                  : "Ask anything or say 'create flow diagram' (steps, tools, code, timestamps)..."
              }
              className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3.5 text-xs sm:text-sm text-ink placeholder:text-muted focus:border-ink/40 focus:outline-none"
            />
            <button
              type="submit"
              disabled={aiLoading || !questionInput.trim()}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white transition active:scale-95 hover:opacity-90 disabled:opacity-50"
            >
              {aiLoading && aiTab === "ask" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Ask Copilot</span>
            </button>
          </form>

          {/* Starter prompt chips when on Notebook Chat with no turns yet */}
          {aiTab === "ask" && chatTurns.length === 0 && !aiLoading && (
            <div className="flex flex-wrap gap-1.5">
              {STARTER_PROMPTS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  disabled={aiLoading}
                  onClick={() => runAiAnalyze("ask", starter)}
                  className="rounded-full border border-border bg-canvas/80 px-3 py-1 text-[11px] font-medium text-ink transition hover:border-accent hover:text-white"
                >
                  {starter}
                </button>
              ))}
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

          {/* Structured Notebook Chat Thread */}
          {aiTab === "ask" && (chatTurns.length > 0 || aiLoading) && (
            <div className="space-y-3 border-t border-border pt-3 text-xs">
              {chatTurns.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-md bg-elevated px-2 py-0.5 font-medium text-ink">
                      {interactionId
                        ? `Memory active • Turn ${Math.ceil(chatTurns.length / 2)}`
                        : `Turn ${Math.ceil(chatTurns.length / 2)}`}
                    </span>
                    {modelUsed && <span>Model: {modelUsed}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyNotebookChat}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1 text-ink hover:border-ink/40"
                    >
                      {chatCopied ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span>Copied Markdown!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy Structured Chat</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleClearNotebookChat}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1 text-muted hover:text-accent"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="max-h-[680px] space-y-3 overflow-y-auto pr-1">
                {chatTurns.map((turn) => {
                  if (turn.role === "user") {
                    return (
                      <div key={turn.id} className="flex justify-end">
                        <div className="max-w-[90%] rounded-2xl rounded-br-sm bg-elevated px-3.5 py-2.5 text-xs sm:max-w-[78%] sm:text-sm font-medium text-white">
                          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                            You asked
                          </p>
                          <p className="break-words">{turn.content}</p>
                        </div>
                      </div>
                    );
                  }

                  const structured = structureLegacyProseTurn(turn);
                  const isLatestAssistant = turn.id === latestAssistantTurnId;

                  return (
                    <div
                      key={turn.id}
                      className="rounded-2xl border border-border bg-[#1b1b1b] p-3.5 sm:p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-white">
                          ✦ Notebook Copilot Answer
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                            turn.fromMetadataFallback || turn.quotaFallback
                              ? "border-amber-500/30 bg-canvas text-amber-200"
                              : "border-border bg-canvas text-sky-300"
                          }`}
                        >
                          {structured.sourceLabel ||
                            (turn.fromMetadataFallback
                              ? "Description & Top Comments"
                              : "Video + Audio + Comments")}
                        </span>
                      </div>

                      {/* TL;DR Direct Answer Callout */}
                      <div className="rounded-xl border-l-4 border-accent bg-canvas px-3.5 py-2.5">
                        <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-accent">
                          Direct Answer
                        </p>
                        <p className="text-xs sm:text-sm font-medium leading-relaxed text-white">
                          {renderCitedText(structured.directAnswer, jumpToSeconds)}
                        </p>
                      </div>

                      {/* Rendered Visual Diagram when generated */}
                      {structured.diagram && (
                        <MermaidDiagram
                          diagram={structured.diagram}
                          onJump={jumpToSeconds}
                        />
                      )}

                      {/* Structured Topic Section Cards */}
                      {structured.sections.length > 0 && (
                        <div
                          className={`grid gap-2.5 ${
                            structured.sections.length > 1 ? "md:grid-cols-2" : ""
                          }`}
                        >
                          {structured.sections.map((sec, sIdx) => (
                            <div
                              key={sIdx}
                              className="rounded-xl border border-border bg-canvas p-3 space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <h4 className="text-[11px] font-bold uppercase tracking-wide text-white">
                                  {sec.title}
                                </h4>
                                {sec.time && sec.seconds !== undefined && (
                                  <button
                                    type="button"
                                    onClick={() => jumpToSeconds(sec.seconds!)}
                                    className="inline-flex items-center gap-1 rounded-md bg-accent/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-accent transition hover:bg-accent/30"
                                  >
                                    <span>▶</span>
                                    <span>{sec.time}</span>
                                  </button>
                                )}
                              </div>

                              <ul className="space-y-1.5 text-xs leading-relaxed text-ink">
                                {sec.points.map((pt, pIdx) => (
                                  <li key={pIdx} className="flex items-start gap-2">
                                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                                    <div className="min-w-0 flex-1 break-words">
                                      {pt.lead && (
                                        <span className="font-semibold text-white">{pt.lead}: </span>
                                      )}
                                      <span>{renderCitedText(pt.detail, jumpToSeconds)}</span>
                                      {pt.time && pt.seconds !== undefined && (
                                        <button
                                          type="button"
                                          onClick={() => jumpToSeconds(pt.seconds!)}
                                          className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent transition hover:bg-accent/30"
                                        >
                                          <span>▶</span>
                                          <span>{pt.time}</span>
                                        </button>
                                      )}
                                    </div>
                                  </li>
                                ))}
                              </ul>

                              {sec.codeOrQuote && (
                                <div className="overflow-x-auto rounded-lg border border-sky-500/30 bg-[#0b1220] px-2.5 py-2 font-mono text-[11px] text-sky-200">
                                  {sec.codeOrQuote}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Cited Moments Strip */}
                      {structured.citedMoments.length > 0 && (
                        <div className="space-y-1.5 pt-0.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                            Cited Moments (Click to Seek)
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {structured.citedMoments.map((m, mIdx) => (
                              <button
                                key={mIdx}
                                type="button"
                                onClick={() => jumpToSeconds(m.seconds)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs transition hover:border-ink/40"
                              >
                                <span className="font-mono font-bold text-accent">▶ {m.time}</span>
                                <span className="text-ink">{m.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Scope / Not Mentioned Banner */}
                      {structured.notMentioned && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                          <span className="font-semibold">Not Covered / Scope Note: </span>
                          {structured.notMentioned}
                        </div>
                      )}

                      {/* Suggested Follow-up Chips on latest assistant turn */}
                      {isLatestAssistant &&
                        !aiLoading &&
                        structured.followUps.length > 0 && (
                          <div className="space-y-1.5 border-t border-border pt-2.5">
                            <p className="text-[11px] font-medium text-muted">
                              Suggested Follow-ups
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {structured.followUps.map((f, fIdx) => (
                                <button
                                  key={fIdx}
                                  type="button"
                                  disabled={aiLoading}
                                  onClick={() => runAiAnalyze("ask", f)}
                                  className="rounded-full border border-border bg-elevated px-3 py-1 text-[11px] font-medium text-ink transition hover:border-accent hover:text-white"
                                >
                                  ↳ {f}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  );
                })}

                {aiLoading && (
                  <div className="flex items-center gap-2 rounded-xl border border-border bg-canvas/70 px-3.5 py-2.5 text-xs text-muted">
                    <Loader2 className="h-4 w-4 animate-spin text-accent" />
                    <span>Reading video timeline &amp; structuring sources...</span>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
            </div>
          )}

          {aiLoading && aiTab !== "ask" && (
            <div className="flex items-center gap-2 text-xs text-muted py-2">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              <span>Gemini is structuring insights for this video...</span>
            </div>
          )}

          {!aiLoading && aiTab === "summary" && summaryData && (
            <div className="space-y-3.5 border-t border-border pt-3 text-xs">
              <div className="rounded-xl border-l-4 border-accent bg-canvas px-3.5 py-2.5">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-accent">
                  Executive Summary
                </p>
                <p className="text-xs sm:text-sm leading-relaxed text-white">
                  {renderCitedText(summaryData.summary, jumpToSeconds)}
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {summaryData.takeaways.length > 0 && (
                  <div className="rounded-xl border border-border bg-canvas p-3 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-white">
                      Key Takeaways
                    </p>
                    <ul className="space-y-1.5 text-ink">
                      {summaryData.takeaways.map((point, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                          <span>{renderCitedText(point, jumpToSeconds)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {summaryData.chapters.length > 0 && (
                  <div className="rounded-xl border border-border bg-canvas p-3 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-white">
                      Clickable Chapters
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {summaryData.chapters.map((ch, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => jumpToSeconds(ch.seconds)}
                          className="rounded-lg border border-border bg-[#161616] px-2.5 py-1 text-left transition hover:border-accent hover:text-white"
                        >
                          <span className="font-mono font-semibold text-accent">▶ {ch.time}</span>{" "}
                          <span className="text-ink">{ch.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {!aiLoading && aiTab === "verdict" && verdictData && (
            <div className="space-y-3 border-t border-border pt-3 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold ${
                  verdictData.rating === "Worth Watching"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : verdictData.rating === "Mixed / Skimmable"
                      ? "bg-amber-500/15 text-amber-200"
                      : "bg-rose-500/15 text-rose-300"
                }`}
              >
                Verdict: {verdictData.rating}
              </span>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-canvas p-3 space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Title Honesty
                  </p>
                  <p className="leading-relaxed text-ink">
                    {renderCitedText(verdictData.deliversOnTitle, jumpToSeconds)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-canvas p-3 space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Pacing &amp; Fluff
                  </p>
                  <p className="leading-relaxed text-ink">
                    {renderCitedText(verdictData.pacingNote, jumpToSeconds)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-canvas p-3 space-y-1">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Best For
                  </p>
                  <p className="leading-relaxed text-ink">
                    {renderCitedText(verdictData.bestFor, jumpToSeconds)}
                  </p>
                </div>
              </div>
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

              <div className="rounded-xl border-l-4 border-accent bg-canvas px-3.5 py-2.5">
                <p className="leading-relaxed text-ink">
                  {renderCitedText(notesData.overview, jumpToSeconds)}
                </p>
              </div>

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
                      className="rounded-xl border border-border bg-canvas p-3 space-y-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => jumpToSeconds(sec.seconds)}
                          className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent hover:bg-accent/25"
                        >
                          ▶ {sec.time}
                        </button>
                        <span className="font-semibold text-white">{sec.heading}</span>
                      </div>
                      {sec.bullets.length > 0 && (
                        <ul className="list-disc space-y-1 pl-4 text-muted">
                          {sec.bullets.map((b, bIdx) => (
                            <li key={bIdx}>{renderCitedText(b, jumpToSeconds)}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {notesData.takeaways.length > 0 && (
                <div className="rounded-xl border border-border bg-canvas p-3 space-y-1.5">
                  <p className="font-semibold text-white">Key Takeaways:</p>
                  <ul className="list-disc space-y-1 pl-4 text-ink">
                    {notesData.takeaways.map((t, idx) => (
                      <li key={idx}>{renderCitedText(t, jumpToSeconds)}</li>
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
                      className="rounded-xl border border-border bg-canvas p-3 space-y-2"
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
                          <span>{renderCitedText(q.explanation, jumpToSeconds)}</span>
                          {q.time && q.seconds !== undefined && (
                            <button
                              type="button"
                              onClick={() => jumpToSeconds(q.seconds!)}
                              className="shrink-0 rounded bg-accent/15 px-2 py-0.5 font-mono font-semibold text-accent hover:bg-accent/25"
                            >
                              Review ▶ {q.time}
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
