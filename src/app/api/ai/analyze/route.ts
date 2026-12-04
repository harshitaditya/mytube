import { NextRequest, NextResponse } from "next/server";
import {
  analyzeYouTubeVideo,
  type AiAnalyzeMode,
  type AiLanguage,
  GeminiApiError,
  type NotebookChatHistoryItem
} from "@/lib/gemini-server";

interface AnalyzeBody {
  videoId?: string;
  mode?: AiAnalyzeMode;
  language?: AiLanguage;
  question?: string;
  previousInteractionId?: string;
  modelUsed?: string;
  history?: NotebookChatHistoryItem[];
}

const VALID_MODES = new Set<AiAnalyzeMode>(["summary", "verdict", "ask", "notes", "quiz"]);

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as AnalyzeBody;
    const videoId = body.videoId?.trim() ?? "";
    if (!videoId) {
      return NextResponse.json(
        { error: "videoId is required.", code: "MISSING_VIDEO_ID" },
        { status: 400 }
      );
    }

    const mode: AiAnalyzeMode =
      body.mode && VALID_MODES.has(body.mode) ? body.mode : "summary";

    const history = Array.isArray(body.history)
      ? body.history
          .filter(
            (t): t is NotebookChatHistoryItem =>
              Boolean(t) &&
              (t.role === "user" || t.role === "assistant") &&
              typeof t.content === "string" &&
              t.content.trim().length > 0
          )
          .slice(-8)
      : undefined;

    const result = await analyzeYouTubeVideo({
      videoId,
      mode,
      language: body.language || "english",
      question: body.question,
      previousInteractionId: body.previousInteractionId?.trim() || undefined,
      modelUsed: body.modelUsed?.trim() || undefined,
      history
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof GeminiApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Failed to analyze video.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
