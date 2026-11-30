import { NextRequest, NextResponse } from "next/server";
import {
  fetchFeed,
  fetchWorldTrending,
  resolveApiKey,
  YouTubeApiError
} from "@/lib/youtube-server";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const apiKey = resolveApiKey();
    const isWorld = searchParams.get("world") === "1";
    const categoryId = searchParams.get("categoryId") || "0";
    const longForm = searchParams.get("longForm") === "1";

    if (isWorld) {
      const tokensRaw = searchParams.get("worldTokens");
      let pageTokens: Record<string, string> | undefined;
      if (tokensRaw) {
        try {
          pageTokens = JSON.parse(tokensRaw) as Record<string, string>;
        } catch {
          pageTokens = undefined;
        }
      }
      const result = await fetchWorldTrending({
        categoryId,
        pageTokens,
        longForm,
        apiKey
      });
      return NextResponse.json(result);
    }

    const country = searchParams.get("country") || "IN";
    const indiaState = searchParams.get("state") || "ALL";
    const pageToken = searchParams.get("pageToken") || undefined;

    const result = await fetchFeed({
      country,
      indiaState,
      categoryId,
      pageToken,
      longForm,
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
