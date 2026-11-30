import { NextRequest, NextResponse } from "next/server";
import { fetchFeed, resolveApiKey, YouTubeApiError } from "@/lib/youtube-server";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const apiKey = resolveApiKey(request.headers.get("x-yt-api-key"));
    const country = searchParams.get("country") || "IN";
    const indiaState = searchParams.get("state") || "ALL";
    const categoryId = searchParams.get("categoryId") || "0";
    const pageToken = searchParams.get("pageToken") || undefined;

    const result = await fetchFeed({
      country,
      indiaState,
      categoryId,
      pageToken,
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
      { error: "Failed to load feed.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
