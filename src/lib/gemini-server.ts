import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { formatCompactNumber, formatDuration } from "@/lib/format";
import { hydrateVideosByIds, resolveApiKey } from "@/lib/youtube-server";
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

const VIDEO_MODEL_CHAIN = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3-flash-preview",
  "gemini-3.6-flash"
] as const;

const TEXT_MODEL_CHAIN = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
  "gemini-3.7-flash",
  "gemini-3.8-flash"
] as const;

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

function createGeminiClient(apiKey: string, timeoutMs = 28000): GoogleGenAI {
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

  // Skip exhausted or unavailable model for 30 minutes (daily caps reset asynchronously)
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
    const label = match[2].replace(/https?:\/\/\S+/g, "").trim();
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
    .map((line) => line.replace(/https?:\/\/\S+/g, "").trim())
    .filter((line) => line.length >= 24 && !line.startsWith("#") && !/^[@\W]+$/.test(line))
    .slice(0, 6);
}

function buildDeterministicVideoFallback(params: {
  video: VideoItem;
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
  const { video, mode, question } = params;
  const chapters = extractChaptersFromDescription(video.description || "");
  const cleanLines = extractCleanDescriptionLines(video.description || "");
  const durationLabel = formatDuration(video.durationSeconds) || "Unknown duration";
  const viewsLabel =
    video.viewCount !== undefined ? `${formatCompactNumber(video.viewCount)} views` : "Public video";

  if (mode === "summary") {
    return {
      summary: `"${video.title}" by ${video.channelTitle} (${durationLabel}, ${viewsLabel}). ${cleanLines[0] || "Prepared from official YouTube video details while live AI quota refreshes."}`,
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
            ? `Video has ${chapters.length} timestamped sections starting at ${chapters[0].time} (${chapters[0].label}).`
            : `Total runtime is ${durationLabel}; check the description or scrub to the main topic.`,
        bestFor: "Viewers looking for insights from this creator; generated from video metadata because Gemini Free Tier daily quota is currently paused."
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
            bullets: [`Covers "${ch.label}" starting at ${ch.time}.`]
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
        overview: `${video.channelTitle} • ${durationLabel}. Notes extracted from official YouTube metadata & chapter markers (AI quota fallback active).`,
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
              explanation: `The creator chapter marker at ${firstChapter.time} covers "${firstChapter.label}".`,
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
              explanation: `Jump to ${secondChapter.time} to review "${secondChapter.label}".`,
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

  const q = (question || "").toLowerCase();
  const matchedLine =
    cleanLines.find((line) =>
      q
        .split(/\s+/)
        .filter((w) => w.length > 3)
        .some((w) => line.toLowerCase().includes(w))
    ) || cleanLines[0];

  const chapterSummary =
    chapters.length > 0
      ? `\n\nChapters found:\n${chapters.map((c) => `• [${c.time}] ${c.label}`).join("\n")}`
      : "";

  return {
    answer: `Based on official details for "${video.title}" by ${video.channelTitle} (${durationLabel}):\n${matchedLine || "No detailed transcript lines were available in the description."}${chapterSummary}\n\n(Note: Live Gemini video quota reached today's Free Tier cap, so this instant reply used official YouTube metadata.)`,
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
  prompt: string,
  timeoutMs = 20000
): Promise<string | null> {
  for (let keyIdx = 0; keyIdx < keys.length; keyIdx++) {
    const ai = createGeminiClient(keys[keyIdx], timeoutMs);
    for (const model of TEXT_MODEL_CHAIN) {
      if (isCoolingDown(keyIdx, model)) continue;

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
            { timeout: timeoutMs, maxRetries: 0 }
          ),
          timeoutMs + 500,
          `interactions.create(${model})`
        )) as {
          output_text?: string;
          outputs?: Array<{ type?: string; text?: string }>;
        };
        const text = extractInteractionText(interaction);
        if (text) return text;
      } catch (err) {
        const msg = describeError(err);
        markModelCooldownIfQuota(keyIdx, model, msg);
        console.error(`[gemini] text key#${keyIdx + 1} ${model} failed:`, msg);

        if (
          !msg.includes("429") &&
          !msg.includes("503") &&
          !msg.includes("timed out") &&
          !msg.includes("404")
        ) {
          try {
            const res = await withTimeout(
              ai.models.generateContent({
                model,
                contents: prompt,
                config: {
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  abortSignal: AbortSignal.timeout(timeoutMs)
                }
              }),
              timeoutMs + 500,
              `generateContent(${model})`
            );
            const text = res.text?.trim() ?? "";
            if (text) return text;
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

async function callWithVideoFallback(
  keys: string[],
  videoId: string,
  prompt: string
): Promise<{
  text?: string;
  fromMetadataFallback: boolean;
  video?: VideoItem;
}> {
  const videoUri = `https://www.youtube.com/watch?v=${videoId}`;

  // 1. Try video understanding across keys + active models, skipping 429 cooldown entries
  for (let keyIdx = 0; keyIdx < keys.length; keyIdx++) {
    const ai = createGeminiClient(keys[keyIdx], 28000);
    for (const model of VIDEO_MODEL_CHAIN) {
      if (isCoolingDown(keyIdx, model)) continue;

      try {
        const useAgentic = model === "gemini-3.5-flash-lite" || model === "gemini-3.6-flash";
        const interaction = (await withTimeout(
          ai.interactions.create(
            {
              model,
              input: [
                { type: "text", text: prompt },
                {
                  type: "video",
                  uri: videoUri,
                  resolution: "low",
                  ...(useAgentic ? { processing: "agentic" as const } : {})
                }
              ],
              generation_config: {
                thinking_level: "low"
              }
            },
            { timeout: 26000, maxRetries: 0 }
          ),
          26500,
          `interactions.create(${model}, video)`
        )) as {
          output_text?: string;
          outputs?: Array<{ type?: string; text?: string }>;
        };
        const text = extractInteractionText(interaction);
        if (text) return { text, fromMetadataFallback: false };
      } catch (err) {
        const msg = describeError(err);
        markModelCooldownIfQuota(keyIdx, model, msg);
        console.error(`[gemini] video key#${keyIdx + 1} (${model}) failed:`, msg);
      }
    }
  }

  // 2. Hydrate YouTube metadata and try AI text fallback (or return video for deterministic fallback)
  let hydratedVideo: VideoItem | undefined;
  try {
    const ytKey = resolveApiKey();
    const [video] = await withTimeout(
      hydrateVideosByIds([videoId], ytKey),
      8000,
      "hydrateVideosByIds"
    );
    hydratedVideo = video;
  } catch (err) {
    console.error("[gemini] hydrateVideosByIds failed:", describeError(err));
  }

  if (hydratedVideo) {
    const metaPrompt = `Note: Direct video stream was unavailable, so answer strictly using this official YouTube metadata (do not invent unseen details).
Title: ${hydratedVideo.title}
Channel: ${hydratedVideo.channelTitle}
Duration: ${formatDuration(hydratedVideo.durationSeconds) || "Unknown"}
Description:
${hydratedVideo.description.slice(0, 1800)}

Task:
${prompt}`;

    const text = await callTextWithFallback(keys, metaPrompt, 20000);
    if (text) {
      return { text, fromMetadataFallback: true, video: hydratedVideo };
    }
  }

  return { fromMetadataFallback: true, video: hydratedVideo };
}

function buildAnalyzePrompt(mode: AiAnalyzeMode, langNote: string, question?: string): string {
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

  const q = question?.trim() || "What is the main point of this video?";
  return `${langNote}
Answer this specific question about the YouTube video concisely and accurately (include timestamps like [02:15] when helpful):
Question: ${q}`;
}

export async function analyzeYouTubeVideo(params: {
  videoId: string;
  mode: AiAnalyzeMode;
  language?: AiLanguage;
  question?: string;
}): Promise<{
  summary?: string;
  takeaways?: string[];
  chapters?: AiChapter[];
  verdict?: AiVerdict;
  answer?: string;
  notes?: AiStudyNotes;
  quiz?: AiQuizData;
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

  const prompt = buildAnalyzePrompt(params.mode, langNote, params.question);
  const { text, fromMetadataFallback, video } = await callWithVideoFallback(
    keys,
    params.videoId,
    prompt
  );

  // Zero-error deterministic fallback if all Gemini quotas/models are exhausted
  if (!text) {
    if (video) {
      return buildDeterministicVideoFallback({
        video,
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
        ? `${text}\n\n(Note: Based on video title/description because direct video stream analysis was unavailable.)`
        : text,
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
      title: parsed?.title || video?.title || "Video Study Notes",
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
  const cleanPrompt = params.prompt.trim();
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

  const raw = await callTextWithFallback(keys, instruction, 18000);
  if (!raw) {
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
  }>(raw);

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
