import { NextRequest, NextResponse } from "next/server";
import { resolveApiKey, searchVideos, YouTubeApiError } from "@/lib/youtube-server";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const q = searchParams.get("q")?.trim() ?? "";
    if (!q) {
      return NextResponse.json(
        { error: "Search query 'q' is required.", code: "MISSING_QUERY" },
        { status: 400 }
      );
    }

    const apiKey = resolveApiKey(request.headers.get("x-yt-api-key"));
    const result = await searchVideos({
      q,
      country: searchParams.get("country") || "IN",
      indiaState: searchParams.get("state") || "ALL",
      duration: searchParams.get("duration") || "any",
      order: searchParams.get("order") || "relevance",
      eventType: searchParams.get("eventType") || "none",
      pageToken: searchParams.get("pageToken") || undefined,
      apiKey
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof YouTubeApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Failed to search YouTube.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
