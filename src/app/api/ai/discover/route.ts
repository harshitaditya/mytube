import { NextRequest, NextResponse } from "next/server";
import { discoverVideosWithAI, GeminiApiError } from "@/lib/gemini-server";

interface DiscoverBody {
  prompt?: string;
  country?: string;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as DiscoverBody;
    const prompt = body.prompt?.trim() ?? "";
    if (!prompt) {
      return NextResponse.json(
        { error: "Discovery prompt is required.", code: "MISSING_PROMPT" },
        { status: 400 }
      );
    }

    const result = await discoverVideosWithAI({
      prompt,
      currentCountry: body.country || "IN"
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
      { error: "Failed to run AI discovery.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
