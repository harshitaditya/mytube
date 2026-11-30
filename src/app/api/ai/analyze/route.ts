import { NextRequest, NextResponse } from "next/server";
import { analyzeYouTubeVideo, GeminiApiError } from "@/lib/gemini-server";

interface AnalyzeBody {
  videoId?: string;
  mode?: "summary" | "verdict" | "ask";
  language?: "english" | "hinglish" | "hindi";
  question?: string;
}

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

    const mode =
      body.mode === "verdict" || body.mode === "ask" || body.mode === "summary"
        ? body.mode
        : "summary";

    const result = await analyzeYouTubeVideo({
      videoId,
      mode,
      language: body.language || "english",
      question: body.question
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
