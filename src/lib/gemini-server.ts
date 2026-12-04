import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { formatCompactNumber, formatDuration } from "@/lib/format";
import {
  fetchVideoTopComments,
  hydrateVideosByIds,
  resolveApiKey,
  sanitizeUnicode
} from "@/lib/youtube-server";
import type {
  AiChapter,
  AiNoteSection,
  AiQuizData,
  AiQuizQuestion,
  AiStudyNotes,
  AiVerdict,
  VideoItem
} from "@/types/youtube";

export type AiAnalyzeMode = "summary" | "verdict" | "ask" | "notes" | "quiz";
export type AiLanguage = "english" | "hinglish" | "hindi";

export interface NotebookChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

const VIDEO_MODEL_CHAIN = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
  "gemini-3.7-flash",
  "gemini-3.8-flash"
] as const;

const TEXT_MODEL_CHAIN = [
  "gemini-3.5-flash-lite",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
  "gemini-3.7-flash",
  "gemini-3.8-flash",
  "gemini-3.5-flash"
] as const;

const AGENTIC_MODELS = new Set<string>([
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.8-flash"
]);

const aiCache = new Map<string, { expiresAt: number; data: unknown }>();
const modelCooldownUntil = new Map<string, number>();

export class GeminiApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = "GEMINI_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function resolveGeminiKeys(): string[] {
  const candidates = [
    process.env.Gemini_Api_key,
    process.env.Gemini_Api_key_2,
    process.env.Gemini_Api_key_3,
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY
  ]
    .map((k) => k?.trim())
    .filter((k): k is string => Boolean(k));

  const unique = Array.from(new Set(candidates));
  if (unique.length === 0) {
    throw new GeminiApiError(
      "Missing Gemini API key. Add Gemini_Api_key in Railway Variables to enable AI features.",
      400,
      "MISSING_GEMINI_KEY"
    );
  }
  return unique;
}

function createGeminiClient(apiKey: string, timeoutMs = 22000): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      timeout: timeoutMs,
      retryOptions: { attempts: 1 }
    }
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function cooldownKey(keyIndex: number, model: string): string {
  return `${keyIndex}:${model}`;
}

function isCoolingDown(keyIndex: number, model: string): boolean {
  const until = modelCooldownUntil.get(cooldownKey(keyIndex, model));
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(cooldownKey(keyIndex, model));
    return false;
  }
  return true;
}

function markModelCooldownIfQuota(keyIndex: number, model: string, message: string): void {
  const isQuota =
    message.includes("429") ||
    message.includes("RESOURCE_EXHAUSTED") ||
    message.includes("Rate limit exceeded");
  const isUnavailable = message.includes("404") || message.includes("NOT_FOUND");
  if (!isQuota && !isUnavailable) return;

  const ttlMs = 30 * 60 * 1000;
  modelCooldownUntil.set(cooldownKey(keyIndex, model), Date.now() + ttlMs);
}

function getAiCached<T>(key: string): T | null {
  const entry = aiCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    aiCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setAiCached(key: string, data: unknown, ttlSeconds = 3600): void {
  if (aiCache.size >= 300) {
    const oldest = aiCache.keys().next().value;
    if (oldest) aiCache.delete(oldest);
  }
  aiCache.set(key, { expiresAt: Date.now() + ttlSeconds * 1000, data });
}

function extractInteractionText(res: {
  id?: string;
  output_text?: string;
  outputs?: Array<{ type?: string; text?: string }>;
}): string {
  if (typeof res.output_text === "string" && res.output_text.trim()) {
    return res.output_text.trim();
  }
  if (Array.isArray(res.outputs)) {
    return res.outputs
      .filter((o) => o?.type === "text" && typeof o.text === "string")
      .map((o) => o.text ?? "")
      .join("\n")
      .trim();
  }
  return "";
}

function parseJsonObject<T>(raw: string): T | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const match = /\{[\s\S]*\}/.exec(cleaned);
    if (!match) return null;
    try {
      return JSON.parse(match[0]) as T;
    } catch {
      return null;
    }
  }
}

function parseTimestampToSeconds(timeStr: string): number {
  const parts = timeStr
    .trim()
    .split(":")
    .map((p) => Number(p))
    .filter((n) => !Number.isNaN(n));
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function extractChaptersFromDescription(description: string): AiChapter[] {
  const chapters: AiChapter[] = [];
  const seen = new Set<string>();
  const lineRegex = /(?:^|\s)((?:\d{1,2}:)?\d{1,2}:\d{2})\s*[-–|•:]?\s*(.{3,80})/gm;
  for (const line of description.split("\n")) {
    const match = lineRegex.exec(line.trim());
    lineRegex.lastIndex = 0;
    if (!match) continue;
    const time = match[1];
    const label = sanitizeUnicode(match[2].replace(/https?:\/\/\S+/g, "").trim(), 80);
    if (!label || seen.has(time)) continue;
    seen.add(time);
    chapters.push({
      time,
      seconds: parseTimestampToSeconds(time),
      label
    });
    if (chapters.length >= 8) break;
  }
  return chapters;
}

function extractCleanDescriptionLines(description: string): string[] {
  return description
    .split("\n")
    .map((line) => sanitizeUnicode(line.replace(/https?:\/\/\S+/g, "").trim(), 240))
    .filter((line) => line.length >= 24 && !line.startsWith("#") && !/^[@\W]+$/.test(line))
    .slice(0, 6);
}

interface VideoGroundingPackage {
  video?: VideoItem;
  comments: string[];
  groundingBlock: string;
}

async function fetchVideoGroundingPackage(videoId: string): Promise<VideoGroundingPackage> {
  try {
    const ytKey = resolveApiKey();
    const [videosRes, commentsRes] = await Promise.allSettled([
      withTimeout(hydrateVideosByIds([videoId], ytKey), 8000, "hydrateVideosByIds"),
      withTimeout(fetchVideoTopComments(videoId, ytKey, 8), 5000, "fetchVideoTopComments")
    ]);

    const video = videosRes.status === "fulfilled" ? videosRes.value[0] : undefined;
    const comments = commentsRes.status === "fulfilled" ? commentsRes.value : [];

    if (!video) {
      return { video: undefined, comments, groundingBlock: "" };
    }

    const durationLabel = formatDuration(video.durationSeconds) || "Unknown";
    const viewsLabel =
      video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : "Unknown";
    const title = sanitizeUnicode(video.title || "Untitled Video", 200);
    const channelTitle = sanitizeUnicode(video.channelTitle || "Unknown Channel", 100);
    const desc = sanitizeUnicode((video.description || "").trim(), 1600);
    const commentsText =
      comments.length > 0 ? sanitizeUnicode(comments.join("\n"), 1200) : "";
    const commentsBlock = commentsText ? `\nTop Creator & Viewer Comments:\n${commentsText}` : "";

    const groundingBlock = sanitizeUnicode(`Official Video Metadata:
Title: ${title}
Channel: ${channelTitle}
Duration: ${durationLabel} | Views: ${viewsLabel}
Description:
${desc || "(No description provided)"}${commentsBlock}`);

    return { video, comments, groundingBlock };
  } catch (err) {
    console.error("[gemini] grounding package failed:", describeError(err));
    return { video: undefined, comments: [], groundingBlock: "" };
  }
}

function buildDeterministicVideoFallback(params: {
  video: VideoItem;
  comments: string[];
  mode: AiAnalyzeMode;
  question?: string;
}): {
  summary?: string;
  takeaways?: string[];
  chapters?: AiChapter[];
  verdict?: AiVerdict;
  answer?: string;
  notes?: AiStudyNotes;
  quiz?: AiQuizData;
  fromMetadataFallback: boolean;
  quotaFallback: boolean;
} {
  const { video, comments, mode, question } = params;
  const chapters = extractChaptersFromDescription(video.description || "");
  const cleanLines = extractCleanDescriptionLines(video.description || "");
  const durationLabel = formatDuration(video.durationSeconds) || "Unknown duration";
  const viewsLabel =
    video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : "Public video";

  if (mode === "summary") {
    return {
      summary: `"${video.title}" by ${video.channelTitle} (${durationLabel}, ${viewsLabel}). ${cleanLines[0] || "Prepared from official YouTube video details while live AI stream cools down."}`,
      takeaways:
        cleanLines.length > 0
          ? cleanLines.slice(0, 4)
          : [
              `Creator: ${video.channelTitle}`,
              `Length: ${durationLabel}`,
              chapters.length > 0
                ? `${chapters.length} creator chapter timestamps extracted below.`
                : "See video description for additional references and links."
            ],
      chapters,
      fromMetadataFallback: true,
      quotaFallback: true
    };
  }

  if (mode === "verdict") {
    return {
      verdict: {
        rating:
          (video.durationSeconds ?? 0) >= 600 || chapters.length >= 2
            ? "Worth Watching"
            : "Mixed / Skimmable",
        deliversOnTitle: `Published by ${video.channelTitle} (${viewsLabel}, ${durationLabel}) covering "${video.title}".`,
        pacingNote:
          chapters.length > 0
            ? `Video has ${chapters.length} timestamped sections starting at [${chapters[0].time}] (${chapters[0].label}).`
            : `Total runtime is ${durationLabel}; check the description or scrub to the main topic.`,
        bestFor:
          "Viewers looking for insights from this creator; generated from video metadata while live AI video processing cools down."
      },
      fromMetadataFallback: true,
      quotaFallback: true
    };
  }

  if (mode === "notes") {
    const sections: AiNoteSection[] =
      chapters.length > 0
        ? chapters.map((ch) => ({
            time: ch.time,
            seconds: ch.seconds,
            heading: ch.label,
            bullets: [`Covers "${ch.label}" starting at [${ch.time}].`]
          }))
        : [
            {
              time: "00:00",
              seconds: 0,
              heading: "Video Overview",
              bullets: cleanLines.length > 0 ? cleanLines.slice(0, 3) : [video.title]
            }
          ];

    return {
      notes: {
        title: video.title,
        overview: `${video.channelTitle} • ${durationLabel}. Notes extracted from official YouTube metadata & chapter markers.`,
        keyConcepts: chapters.length > 0 ? chapters.map((c) => c.label).slice(0, 5) : [video.channelTitle],
        sections,
        takeaways:
          cleanLines.length > 0
            ? cleanLines.slice(0, 4)
            : [`Watch full video (${durationLabel}) by ${video.channelTitle}.`]
      },
      fromMetadataFallback: true,
      quotaFallback: true
    };
  }

  if (mode === "quiz") {
    const firstChapter = chapters[0];
    const secondChapter = chapters[1];
    const questions: AiQuizQuestion[] = [
      {
        question: `Which channel published "${video.title}"?`,
        options: [video.channelTitle, "YouTube Trending Official", "Unknown Creator", "Editorial Mix"],
        correctIndex: 0,
        explanation: `This video is uploaded by ${video.channelTitle}.`,
        time: "00:00",
        seconds: 0
      },
      ...(firstChapter
        ? [
            {
              question: `Which topic begins at ${firstChapter.time} in this video?`,
              options: [
                firstChapter.label,
                "Closing credits",
                "Sponsor disclaimer only",
                "Unlisted bonus clip"
              ],
              correctIndex: 0,
              explanation: `The creator chapter marker at [${firstChapter.time}] covers "${firstChapter.label}".`,
              time: firstChapter.time,
              seconds: firstChapter.seconds
            }
          ]
        : []),
      ...(secondChapter
        ? [
            {
              question: `Around what timestamp does "${secondChapter.label}" appear?`,
              options: [secondChapter.time, "99:59", "00:01", "88:00"],
              correctIndex: 0,
              explanation: `Jump to [${secondChapter.time}] to review "${secondChapter.label}".`,
              time: secondChapter.time,
              seconds: secondChapter.seconds
            }
          ]
        : [
            {
              question: "What is the approximate total length of this video?",
              options: [durationLabel, "10 seconds", "12 hours", "Unknown live stream"],
              correctIndex: 0,
              explanation: `The video duration is ${durationLabel}.`,
              time: "00:00",
              seconds: 0
            }
          ])
    ];

    return {
      quiz: {
        quizTitle: `Quick Check: ${video.title}`,
        questions
      },
      fromMetadataFallback: true,
      quotaFallback: true
    };
  }

  const words = (question || "")
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 3);

  const matchedDesc = cleanLines.filter((line) =>
    words.some((w) => line.toLowerCase().includes(w))
  );
  const matchedComments = comments.filter((c) =>
    words.some((w) => c.toLowerCase().includes(w))
  );

  const bodyLines =
    matchedDesc.length > 0
      ? matchedDesc.slice(0, 3)
      : cleanLines.slice(0, 2);

  const commentNote =
    matchedComments.length > 0
      ? `\n\nRelevant comments:\n${matchedComments.slice(0, 2).map((c) => `• ${c}`).join("\n")}`
      : "";

  const chapterSummary =
    chapters.length > 0
      ? `\n\nChapters:\n${chapters.map((c) => `• [${c.time}] ${c.label}`).join("\n")}`
      : "";

  return {
    answer: `Based on official details for "${video.title}" by ${video.channelTitle} (${durationLabel}):\n${bodyLines.join("\n") || "No detailed transcript lines were available in the description."}${commentNote}${chapterSummary}\n\n(Note: Live Gemini video quota/stream timed out or cooled down, so this instant reply used official YouTube metadata & comments.)`,
    fromMetadataFallback: true,
    quotaFallback: true
  };
}

function buildDeterministicDiscoverFallback(params: {
  prompt: string;
  currentCountry: string;
}): {
  searchQuery: string;
  country?: string;
  duration?: "any" | "short" | "medium" | "long";
  liveOnly?: boolean;
  reason: string;
} {
  const lower = params.prompt.toLowerCase();
  const wantsLong =
    /\b(long|documentary|podcast|lecture|course|full|hour|min\+|20m|30m|45m|deep dive)\b/.test(
      lower
    );
  const wantsShort = /\b(short|quick|1 min|2 min|reel|clip)\b/.test(lower);
  const liveOnly = /\b(live|livestream|stream now)\b/.test(lower);

  const stripped = params.prompt
    .replace(/\b(find me|show me|search for|videos? about|please|can you)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return {
    searchQuery: stripped || params.prompt.trim(),
    country: params.currentCountry,
    duration: wantsLong ? "long" : wantsShort ? "short" : "any",
    liveOnly,
    reason: "Instant smart keyword parse (Gemini Free Tier quota cooling down)."
  };
}

async function callTextWithFallback(
  keys: string[],
  rawPrompt: string,
  budgetMs = 11000
): Promise<{ text: string; modelUsed: string; interactionId?: string } | null> {
  const prompt = sanitizeUnicode(rawPrompt);
  const deadline = Date.now() + budgetMs;

  for (let keyIdx = 0; keyIdx < keys.length; keyIdx++) {
    const remaining = deadline - Date.now();
    if (remaining < 2000) break;
    const ai = createGeminiClient(keys[keyIdx], Math.min(8000, remaining));

    for (const model of TEXT_MODEL_CHAIN) {
      if (isCoolingDown(keyIdx, model)) continue;
      const attemptLeft = deadline - Date.now();
      if (attemptLeft < 2000) return null;
      const callTimeout = Math.min(7500, attemptLeft);

      try {
        const interaction = (await withTimeout(
          ai.interactions.create(
            {
              model,
              input: prompt,
              generation_config: {
                thinking_level: "low"
              }
            },
            { timeout: callTimeout, maxRetries: 0 }
          ),
          callTimeout + 300,
          `interactions.create(${model})`
        )) as {
          id?: string;
          output_text?: string;
          outputs?: Array<{ type?: string; text?: string }>;
        };
        const text = extractInteractionText(interaction);
        if (text) return { text, modelUsed: model, interactionId: interaction.id };
      } catch (err) {
        const msg = describeError(err);
        markModelCooldownIfQuota(keyIdx, model, msg);
        console.error(`[gemini] text key#${keyIdx + 1} ${model} failed:`, msg);

        // If the prompt itself returned 400 Invalid JSON, break out instead of wasting time
        if (msg.includes("400") && msg.includes("Invalid JSON")) {
          return null;
        }
        // Only try generateContent if not a rate-limit/timeout/400/404 issue and budget permits
        if (
          !msg.includes("429") &&
          !msg.includes("503") &&
          !msg.includes("timed out") &&
          !msg.includes("404") &&
          !msg.includes("400") &&
          deadline - Date.now() >= 3000
        ) {
          const gcTimeout = Math.min(6000, deadline - Date.now());
          try {
            const res = await withTimeout(
              ai.models.generateContent({
                model,
                contents: prompt,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  abortSignal: AbortSignal.timeout(gcTimeout)
                }
              }),
              gcTimeout + 300,
              `generateContent(${model})`
            );
            const text = res.text?.trim() ?? "";
            if (text) return { text, modelUsed: model };
          } catch (gcErr) {
            const gcMsg = describeError(gcErr);
            markModelCooldownIfQuota(keyIdx, model, gcMsg);
            console.error(`[gemini] generateContent key#${keyIdx + 1} ${model} failed:`, gcMsg);
          }
        }
      }
    }
  }
  return null;
}

function buildConversationReplayPrompt(
  prompt: string,
  groundingBlock: string,
  history?: NotebookChatHistoryItem[]
): string {
  const recentHistory = (history ?? []).slice(-6);
  const historySection =
    recentHistory.length > 0
      ? `\nPrevious Conversation Turns:\n${recentHistory
          .map(
            (t) =>
              `${t.role === "user" ? "User" : "Copilot"}: ${sanitizeUnicode(t.content, 600)}`
          )
          .join("\n")}\n`
      : "";

  const metaSection = groundingBlock ? `\n${groundingBlock}\n` : "";
  return sanitizeUnicode(`${metaSection}${historySection}\n${prompt}`);
}

async function callWithVideoFallback(params: {
  keys: string[];
  videoId: string;
  mode: AiAnalyzeMode;
  prompt: string;
  metadataSafePrompt?: string;
  previousInteractionId?: string;
  preferredModel?: string;
  history?: NotebookChatHistoryItem[];
}): Promise<{
  text?: string;
  interactionId?: string;
  modelUsed?: string;
  fromMetadataFallback: boolean;
  grounding: VideoGroundingPackage;
}> {
  const {
    keys,
    videoId,
    mode,
    prompt,
    metadataSafePrompt,
    previousInteractionId,
    preferredModel,
    history
  } = params;
  const videoUri = `https://www.youtube.com/watch?v=${videoId}`;

  const grounding = await fetchVideoGroundingPackage(videoId);
  const durationSeconds = grounding.video?.durationSeconds ?? 0;

  // Overall request deadline budget (~30s total) so UI never hangs 60-150s on long/503 videos
  const overallDeadline = Date.now() + 30000;
  const videoDeadline = Date.now() + 21000;

  // Step 0: Fast stateful follow-up continuation (14s cap) when video context is already cached
  if (mode === "ask" && previousInteractionId && preferredModel) {
    for (let keyIdx = 0; keyIdx < keys.length; keyIdx++) {
      if (isCoolingDown(keyIdx, preferredModel)) continue;
      const ai = createGeminiClient(keys[keyIdx], 15000);
      try {
        const followUp = (await withTimeout(
          ai.interactions.create(
            {
              model: preferredModel,
              input: sanitizeUnicode(prompt),
              previous_interaction_id: previousInteractionId,
              generation_config: {
                thinking_level: "low"
              }
            },
            { timeout: 14000, maxRetries: 0 }
          ),
          14500,
          `interactions.create(${preferredModel}, continuation)`
        )) as {
          id?: string;
          output_text?: string;
          outputs?: Array<{ type?: string; text?: string }>;
        };
        const text = extractInteractionText(followUp);
        if (text) {
          return {
            text,
            interactionId: followUp.id,
            modelUsed: preferredModel,
            fromMetadataFallback: false,
            grounding
          };
        }
      } catch (err) {
        const msg = describeError(err);
        markModelCooldownIfQuota(keyIdx, preferredModel, msg);
        console.error(`[gemini] continuation key#${keyIdx + 1} (${preferredModel}) failed:`, msg);
        // Only try continuation once across first non-cooling key before cleanly falling back
        break;
      }
    }
  }

  // Adaptive token-safe video strategy:
  // - Short clips (<5 min): low-res static for speed (or medium on Ask)
  // - Long videos (>=5 min): agentic mode (up to 88% fewer tokens)
  const isShortClip = durationSeconds > 0 && durationSeconds < 300;
  const fullTextPrompt = buildConversationReplayPrompt(prompt, grounding.groundingBlock, history);

  let videoAttempts = 0;
  let stoppedDueToTimeout = false;

  for (let keyIdx = 0; keyIdx < keys.length && !stoppedDueToTimeout; keyIdx++) {
    const ai = createGeminiClient(keys[keyIdx], 19000);
    for (const model of VIDEO_MODEL_CHAIN) {
      if (isCoolingDown(keyIdx, model)) continue;
      const left = videoDeadline - Date.now();
      if (left < 5000 || videoAttempts >= 3) break;

      videoAttempts += 1;
      const callTimeout = Math.min(18000, left);

      try {
        const useAgentic = !isShortClip && AGENTIC_MODELS.has(model);
        const resolution = isShortClip
          ? mode === "ask"
            ? ("medium" as const)
            : ("low" as const)
          : useAgentic && mode === "ask"
            ? undefined
            : ("low" as const);

        const interaction = (await withTimeout(
          ai.interactions.create(
            {
              model,
              input: [
                {
                  type: "video",
                  uri: videoUri,
                  ...(resolution ? { resolution } : {}),
                  ...(useAgentic ? { processing: "agentic" as const } : {})
                },
                { type: "text", text: fullTextPrompt }
              ],
              generation_config: {
                thinking_level: "low"
              }
            },
            { timeout: callTimeout, maxRetries: 0 }
          ),
          callTimeout + 400,
          `interactions.create(${model}, video)`
        )) as {
          id?: string;
          output_text?: string;
          outputs?: Array<{ type?: string; text?: string }>;
        };
        const text = extractInteractionText(interaction);
        if (text) {
          return {
            text,
            interactionId: interaction.id,
            modelUsed: model,
            fromMetadataFallback: false,
            grounding
          };
        }
      } catch (err) {
        const msg = describeError(err);
        markModelCooldownIfQuota(keyIdx, model, msg);
        console.error(`[gemini] video key#${keyIdx + 1} (${model}) failed:`, msg);

        if (msg.includes("400") && msg.includes("Invalid JSON")) {
          stoppedDueToTimeout = true;
          break;
        }
        // If processing this video timed out (~18s), skip retrying slow video across remaining models
        // and immediately serve fast grounded metadata+comments analysis instead of stalling 60-150s
        if (msg.includes("timed out") || msg.includes("aborted")) {
          stoppedDueToTimeout = true;
          break;
        }
      }
    }
  }

  // Fallback to fast grounded YouTube metadata + comments via text models within remaining budget
  const textBudget = Math.max(6000, overallDeadline - Date.now());
  if (grounding.video && textBudget >= 4000) {
    const safePrompt = buildConversationReplayPrompt(
      metadataSafePrompt || prompt,
      grounding.groundingBlock,
      history
    );
    const metaTaskPrompt = `IMPORTANT: Direct video playback was temporarily unavailable, so you CANNOT see or hear the video frames directly. Answer strictly using ONLY the Official Video Metadata and Top Comments provided below. NEVER invent unseen details or guess timestamps — only mention a timestamp if it literally appears in the Description or Comments.\n\n${safePrompt}`;
    const textRes = await callTextWithFallback(keys, metaTaskPrompt, Math.min(11000, textBudget));
    if (textRes) {
      return {
        text: textRes.text,
        interactionId: undefined,
        modelUsed: textRes.modelUsed,
        fromMetadataFallback: true,
        grounding
      };
    }
  }

  return { fromMetadataFallback: true, grounding };
}

function buildAnalyzePrompt(
  mode: AiAnalyzeMode,
  langNote: string,
  question?: string,
  metadataSafe = false
): string {
  if (mode === "summary") {
    return `${langNote}
Analyze this YouTube video and return ONLY valid JSON with this exact shape:
{
  "summary": "2-3 sentence concise overview of the video.",
  "takeaways": ["Key point 1", "Key point 2", "Key point 3", "Key point 4"],
  "chapters": [
    { "time": "00:00", "label": "Topic covered here" }
  ]
}
Include 4 to 6 accurate chapters with MM:SS timestamps based on the actual video timeline (if only metadata is available, leave chapters as []).`;
  }

  if (mode === "verdict") {
    return `${langNote}
Evaluate whether this YouTube video actually delivers on its title without spoilers. Return ONLY valid JSON with this exact shape:
{
  "rating": "Worth Watching" | "Mixed / Skimmable" | "Clickbait / Fluff",
  "deliversOnTitle": "One clear sentence on whether it answers its title.",
  "pacingNote": "One sentence noting intro/sponsor fluff and where the core content starts (with timestamp if clear).",
  "bestFor": "One sentence explaining who should watch it or skip it."
}`;
  }

  if (mode === "notes") {
    return `${langNote}
Create structured lecture/study notes for this YouTube video. Return ONLY valid JSON with this exact shape:
{
  "title": "Concise study title",
  "overview": "2 sentence overview of what this session teaches.",
  "keyConcepts": ["Concept 1", "Concept 2", "Concept 3", "Concept 4"],
  "sections": [
    {
      "time": "00:00",
      "heading": "Section heading",
      "bullets": ["Clear study point 1", "Clear study point 2"]
    }
  ],
  "takeaways": ["Core takeaway 1", "Core takeaway 2", "Core takeaway 3"]
}
Include 3 to 6 sections with accurate MM:SS timestamps.`;
  }

  if (mode === "quiz") {
    return `${langNote}
Create a short multiple-choice comprehension quiz based on this YouTube video. Return ONLY valid JSON with this exact shape:
{
  "quizTitle": "Quiz title",
  "questions": [
    {
      "question": "Clear question testing understanding?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "1-sentence explanation of why this answer is correct.",
      "time": "01:15"
    }
  ]
}
Include 4 or 5 questions, each with exactly 4 distinct options and valid 0-3 correctIndex.`;
  }

  const q = sanitizeUnicode((question || "").trim(), 500) || "Summarize every key topic covered in this video.";
  if (metadataSafe) {
    return `${langNote}
Answer the user's question strictly from the official YouTube description and top comments above. Do not fabricate timestamps or unseen screen contents; if a detail is absent from the metadata/comments, state clearly that direct video inspection is needed for that exact part.

User Question: ${q}`;
  }

  return `${langNote}
You are acting as a strict NotebookLM-style assistant grounded ONLY in this YouTube video (its spoken audio, on-screen slides/text/code/visuals, official description, and pinned/top comments provided).
Rules:
1. Answer the user's question thoroughly and accurately from the video sources.
2. Always include clickable inline timestamps like [02:15] whenever citing a moment, step, quote, or screen detail.
3. If the requested information is NOT mentioned or shown anywhere in the video, description, or comments, explicitly state that it is not covered in this video rather than guessing.

User Question: ${q}`;
}

export async function analyzeYouTubeVideo(params: {
  videoId: string;
  mode: AiAnalyzeMode;
  language?: AiLanguage;
  question?: string;
  previousInteractionId?: string;
  modelUsed?: string;
  history?: NotebookChatHistoryItem[];
}): Promise<{
  summary?: string;
  takeaways?: string[];
  chapters?: AiChapter[];
  verdict?: AiVerdict;
  answer?: string;
  notes?: AiStudyNotes;
  quiz?: AiQuizData;
  interactionId?: string;
  modelUsed?: string;
  fromMetadataFallback?: boolean;
  quotaFallback?: boolean;
}> {
  const keys = resolveGeminiKeys();
  const lang = params.language || "english";
  const langNote =
    lang === "hinglish"
      ? "Respond in natural Hinglish (Hindi written in Latin/English script)."
      : lang === "hindi"
        ? "Respond in clear Hindi (Devanagari script)."
        : "Respond in clear, concise English.";

  const cacheKey =
    params.mode === "ask"
      ? ""
      : `ai:${params.mode}:${params.videoId}:${lang}`;

  if (cacheKey) {
    const hit = getAiCached<Record<string, unknown>>(cacheKey);
    if (hit) return hit;
  }

  const prompt = buildAnalyzePrompt(params.mode, langNote, params.question, false);
  const metadataSafePrompt =
    params.mode === "ask"
      ? buildAnalyzePrompt(params.mode, langNote, params.question, true)
      : undefined;

  const { text, interactionId, modelUsed, fromMetadataFallback, grounding } =
    await callWithVideoFallback({
      keys,
      videoId: params.videoId,
      mode: params.mode,
      prompt,
      metadataSafePrompt,
      previousInteractionId: params.previousInteractionId,
      preferredModel: params.modelUsed,
      history: params.history
    });

  // Zero-error deterministic fallback if all Gemini quotas/models are exhausted
  if (!text) {
    if (grounding.video) {
      return buildDeterministicVideoFallback({
        video: grounding.video,
        comments: grounding.comments,
        mode: params.mode,
        question: params.question
      });
    }
    throw new GeminiApiError(
      "Gemini Free Tier daily quota reached and video metadata could not be loaded. Try again shortly.",
      429,
      "GEMINI_QUOTA_EXCEEDED"
    );
  }

  if (params.mode === "ask") {
    return {
      answer: fromMetadataFallback
        ? `${text}\n\n(Note: Based on video description & comments because direct video stream analysis was temporarily unavailable.)`
        : text,
      interactionId: fromMetadataFallback ? undefined : interactionId,
      modelUsed: fromMetadataFallback ? undefined : modelUsed,
      fromMetadataFallback
    };
  }

  if (params.mode === "summary") {
    const parsed = parseJsonObject<{
      summary?: string;
      takeaways?: string[];
      chapters?: Array<{ time?: string; label?: string }>;
    }>(text);

    const chapters: AiChapter[] = Array.isArray(parsed?.chapters)
      ? parsed.chapters
          .filter((c) => c?.time && c?.label)
          .map((c) => ({
            time: String(c.time),
            seconds: parseTimestampToSeconds(String(c.time)),
            label: String(c.label)
          }))
      : [];

    const result = {
      summary: parsed?.summary || text,
      takeaways: Array.isArray(parsed?.takeaways) ? parsed.takeaways : [],
      chapters,
      fromMetadataFallback
    };
    if (cacheKey) setAiCached(cacheKey, result, 3600);
    return result;
  }

  if (params.mode === "notes") {
    const parsed = parseJsonObject<{
      title?: string;
      overview?: string;
      keyConcepts?: string[];
      sections?: Array<{ time?: string; heading?: string; bullets?: string[] }>;
      takeaways?: string[];
    }>(text);

    const sections: AiNoteSection[] = Array.isArray(parsed?.sections)
      ? parsed.sections
          .filter((s) => s?.heading)
          .map((s) => {
            const time = String(s.time || "00:00");
            return {
              time,
              seconds: parseTimestampToSeconds(time),
              heading: String(s.heading),
              bullets: Array.isArray(s.bullets) ? s.bullets.map(String) : []
            };
          })
      : [];

    const notes: AiStudyNotes = {
      title: parsed?.title || grounding.video?.title || "Video Study Notes",
      overview: parsed?.overview || text,
      keyConcepts: Array.isArray(parsed?.keyConcepts) ? parsed.keyConcepts.map(String) : [],
      sections,
      takeaways: Array.isArray(parsed?.takeaways) ? parsed.takeaways.map(String) : []
    };
    const result = { notes, fromMetadataFallback };
    if (cacheKey) setAiCached(cacheKey, result, 3600);
    return result;
  }

  if (params.mode === "quiz") {
    const parsed = parseJsonObject<{
      quizTitle?: string;
      questions?: Array<{
        question?: string;
        options?: string[];
        correctIndex?: number;
        explanation?: string;
        time?: string;
      }>;
    }>(text);

    const questions: AiQuizQuestion[] = Array.isArray(parsed?.questions)
      ? parsed.questions
          .filter((q) => q?.question && Array.isArray(q?.options) && q.options.length >= 2)
          .map((q) => {
            const opts = q.options!.slice(0, 4).map(String);
            const rawIdx = Number(q.correctIndex ?? 0);
            const correctIndex =
              Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < opts.length ? rawIdx : 0;
            const time = q.time ? String(q.time) : undefined;
            return {
              question: String(q.question),
              options: opts,
              correctIndex,
              explanation: String(q.explanation || "Based on the video content."),
              ...(time ? { time, seconds: parseTimestampToSeconds(time) } : {})
            };
          })
      : [];

    const result = {
      quiz: {
        quizTitle: parsed?.quizTitle || "Video Comprehension Quiz",
        questions
      },
      fromMetadataFallback
    };
    if (cacheKey && questions.length > 0) setAiCached(cacheKey, result, 3600);
    return result;
  }

  const parsedVerdict = parseJsonObject<AiVerdict>(text);
  const verdict: AiVerdict = {
    rating:
      parsedVerdict?.rating === "Clickbait / Fluff" ||
      parsedVerdict?.rating === "Mixed / Skimmable" ||
      parsedVerdict?.rating === "Worth Watching"
        ? parsedVerdict.rating
        : "Worth Watching",
    deliversOnTitle: parsedVerdict?.deliversOnTitle || text,
    pacingNote: parsedVerdict?.pacingNote || "Check the chapters or video timeline for pacing.",
    bestFor: parsedVerdict?.bestFor || "General viewers interested in this topic."
  };
  const result = { verdict, fromMetadataFallback };
  if (cacheKey) setAiCached(cacheKey, result, 3600);
  return result;
}

export async function discoverVideosWithAI(params: {
  prompt: string;
  currentCountry: string;
}): Promise<{
  searchQuery: string;
  country?: string;
  duration?: "any" | "short" | "medium" | "long";
  liveOnly?: boolean;
  reason: string;
}> {
  const cleanPrompt = sanitizeUnicode(params.prompt.trim(), 300);
  const cacheKey = `ai:discover:${params.currentCountry}:${cleanPrompt.toLowerCase()}`;
  const hit = getAiCached<{
    searchQuery: string;
    country?: string;
    duration?: "any" | "short" | "medium" | "long";
    liveOnly?: boolean;
    reason: string;
  }>(cacheKey);
  if (hit) return hit;

  let keys: string[] = [];
  try {
    keys = resolveGeminiKeys();
  } catch {
    return buildDeterministicDiscoverFallback({
      prompt: cleanPrompt,
      currentCountry: params.currentCountry
    });
  }

  const instruction = `Convert this natural-language video discovery request into optimal YouTube search parameters.
User current country: ${params.currentCountry}
User request: "${cleanPrompt}"

Return ONLY valid JSON:
{
  "searchQuery": "concise 3-7 word YouTube search query",
  "country": "IN|US|JP|GB|KR|DE|FR|CA|AU|BR|SG|AE (omit or keep current if unspecified)",
  "duration": "any|short|medium|long (use long if user wants documentary, podcast, lecture, or >20 min)",
  "liveOnly": false,
  "reason": "short 1-sentence explanation of the search strategy"
}`;

  const textRes = await callTextWithFallback(keys, instruction, 11000);
  if (!textRes?.text) {
    return buildDeterministicDiscoverFallback({
      prompt: cleanPrompt,
      currentCountry: params.currentCountry
    });
  }

  const parsed = parseJsonObject<{
    searchQuery?: string;
    country?: string;
    duration?: "any" | "short" | "medium" | "long";
    liveOnly?: boolean;
    reason?: string;
  }>(textRes.text);

  const result = {
    searchQuery: parsed?.searchQuery?.trim() || cleanPrompt,
    country: parsed?.country,
    duration:
      parsed?.duration && ["any", "short", "medium", "long"].includes(parsed.duration)
        ? parsed.duration
        : "any",
    liveOnly: Boolean(parsed?.liveOnly),
    reason: parsed?.reason || "AI-refined query for your request."
  };

  setAiCached(cacheKey, result, 1800);
  return result;
}
