import { NextRequest, NextResponse } from "next/server";
import { fetchForYouFeed, resolveApiKey, YouTubeApiError } from "@/lib/youtube-server";

interface ForYouBody {
  country?: string;
  state?: string;
  topics?: string[];
  followedChannelIds?: string[];
  onlyFollowed?: boolean;
}

export async function POST(request: NextRequest) {
  try {
    const apiKey = resolveApiKey(request.headers.get("x-yt-api-key"));
    const body = (await request.json().catch(() => ({}))) as ForYouBody;

    const result = await fetchForYouFeed({
      country: body.country || "IN",
      indiaState: body.state || "ALL",
      topics: Array.isArray(body.topics) ? body.topics : [],
      followedChannelIds: Array.isArray(body.followedChannelIds) ? body.followedChannelIds : [],
      onlyFollowed: Boolean(body.onlyFollowed),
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
      { error: "Failed to build personalized feed.", code: "INTERNAL_ERROR" },
      { status: 500 }
    );
  }
}
