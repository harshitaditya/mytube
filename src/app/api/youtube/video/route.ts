import { NextRequest, NextResponse } from "next/server";
import { fetchVideoDetails, resolveApiKey, YouTubeApiError } from "@/lib/youtube-server";

export async function GET(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get("id")?.trim() ?? "";
    if (!id) {
      return NextResponse.json(
        { error: "Video 'id' is required.", code: "MISSING_VIDEO_ID" },
        { status: 400 }
      );
    }

    const apiKey = resolveApiKey(request.headers.get("x-yt-api-key"));
    const result = await fetchVideoDetails(id, apiKey);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof YouTubeApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Failed to load video details.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
