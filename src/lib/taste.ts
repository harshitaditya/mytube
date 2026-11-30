import type { FollowedChannel, VideoItem } from "@/types/youtube";

export const INTEREST_TOPICS = [
  "Tech & AI",
  "Coding",
  "Space",
  "Cinema",
  "Music",
  "Documentaries",
  "Cricket",
  "Gaming",
  "Food",
  "Travel",
  "Finance",
  "Science"
] as const;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "into",
  "over",
  "your",
  "about",
  "official",
  "video",
  "full",
  "new",
  "latest",
  "best",
  "top",
  "live",
  "shorts",
  "short",
  "episode",
  "part",
  "trailer",
  "teaser",
  "review",
  "2024",
  "2025",
  "2026",
  "hindi",
  "tamil",
  "telugu",
  "malayalam",
  "english",
  "india",
  "indian",
  "how",
  "what",
  "why",
  "when",
  "where",
  "who",
  "you",
  "are",
  "was",
  "have",
  "has",
  "will",
  "can"
]);

export function extractVideoKeywords(title: string, maxWords = 3): string[] {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));
  return Array.from(new Set(words)).slice(0, maxWords);
}

export interface TasteSignals {
  topics: string[];
  followedChannelIds: string[];
  hasPersonalSignals: boolean;
}

export function buildTasteSignals(params: {
  history: VideoItem[];
  searchHistory: string[];
  interests: string[];
  followed: FollowedChannel[];
}): TasteSignals {
  const scores = new Map<string, number>();

  // Explicit user interests get strong initial weight
  for (const topic of params.interests) {
    scores.set(topic, (scores.get(topic) ?? 0) + 5);
  }

  // Recent search queries reflect explicit intent
  params.searchHistory.slice(0, 6).forEach((query, idx) => {
    const clean = query.trim();
    if (clean.length >= 3) {
      scores.set(clean, (scores.get(clean) ?? 0) + Math.max(2, 5 - idx));
    }
  });

  // Recent watch history keywords weighted by recency
  params.history.slice(0, 14).forEach((video, idx) => {
    const recencyWeight = Math.max(1, 4 - Math.floor(idx / 4));
    for (const kw of extractVideoKeywords(video.title, 2)) {
      scores.set(kw, (scores.get(kw) ?? 0) + recencyWeight);
    }
  });

  const rankedTopics = Array.from(scores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([topic]) => topic)
    .slice(0, 3);

  const followedChannelIds = params.followed.slice(0, 6).map((c) => c.id);
  const hasPersonalSignals = rankedTopics.length > 0 || followedChannelIds.length > 0;

  return {
    topics: rankedTopics,
    followedChannelIds,
    hasPersonalSignals
  };
}
