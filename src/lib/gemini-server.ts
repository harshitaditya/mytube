import { GoogleGenAI } from "@google/genai";
import type { AiChapter, AiVerdict } from "@/types/youtube";

const GEMINI_MODEL = "gemini-4-hydrogen";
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
  if (aiCache.size >= 200) {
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

  const ai = new GoogleGenAI({ apiKey });
  const videoUri = `https://www.youtube.com/watch?v=${params.videoId}`;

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
Include 4 to 6 accurate chapters with MM:SS timestamps based on the actual video timeline.`;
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

  try {
    const interaction = (await ai.interactions.create({
      model: GEMINI_MODEL,
      input: [
        { type: "text", text: prompt },
        { type: "video", uri: videoUri }
      ]
    })) as {
      output_text?: string;
      outputs?: Array<{ type?: string; text?: string }>;
    };

    const text = extractInteractionText(interaction);
    if (!text) {
      throw new GeminiApiError("Gemini returned an empty response.", 502, "EMPTY_AI_RESPONSE");
    }

    if (params.mode === "ask") {
      return { answer: text };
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
        chapters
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
    const result = { verdict };
    if (cacheKey) setAiCached(cacheKey, result, 3600);
    return result;
  } catch (err) {
    if (err instanceof GeminiApiError) throw err;
    const msg = err instanceof Error ? err.message : "Gemini video analysis failed.";
    throw new GeminiApiError(msg, 502, "GEMINI_CALL_FAILED");
  }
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

  const ai = new GoogleGenAI({ apiKey });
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

  try {
    const interaction = (await ai.interactions.create({
      model: GEMINI_MODEL,
      input: instruction
    })) as {
      output_text?: string;
      outputs?: Array<{ type?: string; text?: string }>;
    };

    const raw = extractInteractionText(interaction);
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
  } catch (err) {
    if (err instanceof GeminiApiError) throw err;
    const msg = err instanceof Error ? err.message : "AI discovery failed.";
    throw new GeminiApiError(msg, 502, "GEMINI_CALL_FAILED");
  }
}
