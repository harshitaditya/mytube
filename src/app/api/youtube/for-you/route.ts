import { NextRequest, NextResponse } from "next/server";
import { fetchForYouFeed, resolveApiKey, YouTubeApiError } from "@/lib/youtube-server";

interface ForYouBody {
  country?: string;
  state?: string;
  topics?: string[];
  followedChannelIds?: string[];
  onlyFollowed?: boolean;
  longForm?: boolean;
  topicPageTokens?: Record<string, string>;
  fallbackPageToken?: string;
}

export async function POST(request: NextRequest) {
  try {
    const apiKey = resolveApiKey();
    const body = (await request.json().catch(() => ({}))) as ForYouBody;

    const result = await fetchForYouFeed({
      country: body.country || "IN",
      indiaState: body.state || "ALL",
      topics: Array.isArray(body.topics) ? body.topics : [],
      followedChannelIds: Array.isArray(body.followedChannelIds) ? body.followedChannelIds : [],
      onlyFollowed: Boolean(body.onlyFollowed),
      longForm: Boolean(body.longForm),
      topicPageTokens: body.topicPageTokens,
      fallbackPageToken: body.fallbackPageToken,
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
