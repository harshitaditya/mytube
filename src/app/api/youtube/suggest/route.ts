import { NextRequest, NextResponse } from "next/server";
import { fetchSearchSuggestions } from "@/lib/youtube-server";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  const country = request.nextUrl.searchParams.get("country") || "IN";

  if (!q) {
    return NextResponse.json({ suggestions: [] });
  }

  const suggestions = await fetchSearchSuggestions(q, country);
  return NextResponse.json({ suggestions });
}
