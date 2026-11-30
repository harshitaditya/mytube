import { createPartFromUri, GoogleGenAI } from "@google/genai";
import { formatDuration } from "@/lib/format";
import { hydrateVideosByIds, resolveApiKey } from "@/lib/youtube-server";
import type { AiChapter, AiVerdict } from "@/types/youtube";

const MODEL_CHAIN = [
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-2.5-flash",
  "gemini-4-hydrogen"
] as const;

const aiCache = new Map<string, { expiresAt: number; data: unknown }>();

export class GeminiApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = "GEMINI_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function resolveGeminiKey(): string {
  const key =
    process.env.Gemini_Api_key?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    "";
  if (!key) {
    throw new GeminiApiError(
      "Missing Gemini API key. Add Gemini_Api_key in Railway Variables to enable AI features.",
      400,
      "MISSING_GEMINI_KEY"
    );
  }
  return key;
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
  if (aiCache.size >= 250) {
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

async function callWithVideoFallback(
  ai: GoogleGenAI,
  videoId: string,
  prompt: string
): Promise<{ text: string; fromMetadataFallback: boolean }> {
  const videoUri = `https://www.youtube.com/watch?v=${videoId}`;
  let lastError: unknown = null;

  // 1. Try v1beta interactions.create with YouTube video URI across model chain
  for (const model of MODEL_CHAIN) {
    try {
      const interaction = (await ai.interactions.create({
        model,
        input: [
          { type: "text", text: prompt },
          { type: "video", uri: videoUri }
        ]
      })) as {
        output_text?: string;
        outputs?: Array<{ type?: string; text?: string }>;
      };
      const text = extractInteractionText(interaction);
      if (text) return { text, fromMetadataFallback: false };
    } catch (err) {
      lastError = err;
    }
  }

  // 2. Fallback to v1beta models.generateContent with createPartFromUri
  for (const model of ["gemini-2.5-flash", "gemini-3.8-flash", "gemini-3.6-flash"]) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: [createPartFromUri(videoUri, "video/mp4"), prompt]
      });
      const text = res.text?.trim() ?? "";
      if (text) return { text, fromMetadataFallback: false };
    } catch (err) {
      lastError = err;
    }
  }

  // 3. Metadata fallback if direct YouTube stream access is blocked/restricted
  try {
    const ytKey = resolveApiKey();
    const [video] = await hydrateVideosByIds([videoId], ytKey);
    if (video) {
      const metaPrompt = `Note: Direct video stream could not be loaded for this YouTube video, so answer strictly using its official YouTube metadata below (do not invent unseen details).
Title: ${video.title}
Channel: ${video.channelTitle}
Duration: ${formatDuration(video.durationSeconds) || "Unknown"}
Description:
${video.description.slice(0, 3000)}

Task:
${prompt}`;

      for (const model of MODEL_CHAIN) {
        try {
          const res = await ai.models.generateContent({
            model,
            contents: metaPrompt
          });
          const text = res.text?.trim() ?? "";
          if (text) return { text, fromMetadataFallback: true };
        } catch (err) {
          lastError = err;
        }
      }
    }
  } catch (err) {
    lastError = err;
  }

  const msg = lastError instanceof Error ? lastError.message : "Gemini video analysis failed.";
  throw new GeminiApiError(msg, 502, "GEMINI_CALL_FAILED");
}

async function callTextWithFallback(ai: GoogleGenAI, prompt: string): Promise<string> {
  let lastError: unknown = null;
  for (const model of MODEL_CHAIN) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: prompt
      });
      const text = res.text?.trim() ?? "";
      if (text) return text;
    } catch (err) {
      lastError = err;
    }
  }
  const msg = lastError instanceof Error ? lastError.message : "Gemini request failed.";
  throw new GeminiApiError(msg, 502, "GEMINI_CALL_FAILED");
}

export async function analyzeYouTubeVideo(params: {
  videoId: string;
  mode: "summary" | "verdict" | "ask";
  language?: "english" | "hinglish" | "hindi";
  question?: string;
}): Promise<{
  summary?: string;
  takeaways?: string[];
  chapters?: AiChapter[];
  verdict?: AiVerdict;
  answer?: string;
  fromMetadataFallback?: boolean;
}> {
  const apiKey = resolveGeminiKey();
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

  // v1beta is required for YouTube video inputs in @google/genai
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });

  let prompt = "";
  if (params.mode === "summary") {
    prompt = `${langNote}
Analyze this YouTube video and return ONLY valid JSON with this exact shape:
{
  "summary": "2-3 sentence concise overview of the video.",
  "takeaways": ["Key point 1", "Key point 2", "Key point 3", "Key point 4"],
  "chapters": [
    { "time": "00:00", "label": "Topic covered here" }
  ]
}
Include 4 to 6 accurate chapters with MM:SS timestamps based on the actual video timeline (if only metadata is available, leave chapters as []).`;
  } else if (params.mode === "verdict") {
    prompt = `${langNote}
Evaluate whether this YouTube video actually delivers on its title without spoilers. Return ONLY valid JSON with this exact shape:
{
  "rating": "Worth Watching" | "Mixed / Skimmable" | "Clickbait / Fluff",
  "deliversOnTitle": "One clear sentence on whether it answers its title.",
  "pacingNote": "One sentence noting intro/sponsor fluff and where the core content starts (with timestamp if clear).",
  "bestFor": "One sentence explaining who should watch it or skip it."
}`;
  } else {
    const q = params.question?.trim() || "What is the main point of this video?";
    prompt = `${langNote}
Answer this specific question about the YouTube video concisely and accurately (include timestamps like [02:15] when helpful):
Question: ${q}`;
  }

  const { text, fromMetadataFallback } = await callWithVideoFallback(ai, params.videoId, prompt);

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
  const apiKey = resolveGeminiKey();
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

  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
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

  const raw = await callTextWithFallback(ai, instruction);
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
