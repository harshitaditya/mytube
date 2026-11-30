import { NextRequest, NextResponse } from "next/server";
import { fetchPlaylistPage, resolveApiKey, YouTubeApiError } from "@/lib/youtube-server";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const id = searchParams.get("id")?.trim() ?? "";
    if (!id) {
      return NextResponse.json(
        { error: "Playlist 'id' is required.", code: "MISSING_PLAYLIST_ID" },
        { status: 400 }
      );
    }

    const apiKey = resolveApiKey(request.headers.get("x-yt-api-key"));
    const pageToken = searchParams.get("pageToken") || undefined;
    const result = await fetchPlaylistPage(id, apiKey, pageToken);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof YouTubeApiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return NextResponse.json(
      { error: "Failed to load playlist.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
