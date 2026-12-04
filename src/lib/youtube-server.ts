import { parseIsoDurationSeconds } from "@/lib/format";
import {
  getCategoryOption,
  getCountryOption,
  getIndiaStateOption,
  isIndiaRegion
} from "@/lib/regions";
import { extractVideoKeywords } from "@/lib/taste";
import type { ChannelItem, PlaylistItem, VideoItem } from "@/types/youtube";

const YT_BASE = "https://www.googleapis.com/youtube/v3";
const WORLD_REGIONS = ["US", "IN", "GB", "JP", "KR", "BR"] as const;
const MAX_CACHE_ENTRIES = 400;

interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const memoryCache = new Map<string, CacheEntry>();

export function sanitizeUnicode(input: string, maxCodePoints?: number): string {
  let clean = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        clean += input[i] + input[i + 1];
        i += 1;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      clean += " ";
      continue;
    }
    clean += input[i];
  }
  if (maxCodePoints !== undefined) {
    return Array.from(clean).slice(0, maxCodePoints).join("");
  }
  return clean;
}

export class YouTubeApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = "YT_API_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function resolveApiKey(): string {
  const key = process.env.YOUTUBE_API_KEY?.trim() || "";
  if (!key) {
    throw new YouTubeApiError(
      "Missing YOUTUBE_API_KEY on server. Add YOUTUBE_API_KEY in Railway Variables or .env.local.",
      400,
      "MISSING_API_KEY"
    );
  }
  return key;
}

function getCached<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached(key: string, data: unknown, ttlSeconds: number): void {
  if (memoryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, {
    expiresAt: Date.now() + ttlSeconds * 1000,
    data
  });
}

async function fetchYouTube<T>(
  endpoint: string,
  params: Record<string, string | undefined>,
  apiKey: string,
  cacheKey?: string,
  ttlSeconds = 900
): Promise<T> {
  if (cacheKey) {
    const hit = getCached<T>(cacheKey);
    if (hit) return hit;
  }

  const url = new URL(`${YT_BASE}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") {
      url.searchParams.set(k, v);
    }
  }
  url.searchParams.set("key", apiKey);

  const response = await fetch(url.toString(), { cache: "no-store" });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const apiErr = (payload as { error?: { message?: string; errors?: Array<{ reason?: string }> } })
      ?.error;
    const reason = apiErr?.errors?.[0]?.reason ?? "";
    const message = apiErr?.message ?? `YouTube API error (${response.status})`;

    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") {
      throw new YouTubeApiError(
        "YouTube API daily quota exceeded. Please try again later.",
        429,
        "QUOTA_EXCEEDED"
      );
    }
    if (reason === "keyInvalid" || response.status === 401) {
      throw new YouTubeApiError("Invalid server YouTube API key.", 401, "INVALID_API_KEY");
    }
    throw new YouTubeApiError(message, response.status, reason || "YT_API_ERROR");
  }

  if (cacheKey) {
    setCached(cacheKey, payload, ttlSeconds);
  }
  return payload as T;
}

interface RawThumbnailSet {
  maxres?: { url: string };
  standard?: { url: string };
  high?: { url: string };
  medium?: { url: string };
  default?: { url: string };
}

function pickThumbnail(thumbs?: RawThumbnailSet): string {
  return (
    thumbs?.maxres?.url ||
    thumbs?.standard?.url ||
    thumbs?.high?.url ||
    thumbs?.medium?.url ||
    thumbs?.default?.url ||
    ""
  );
}

function pickAvatarThumbnail(thumbs?: RawThumbnailSet): string {
  return thumbs?.medium?.url || thumbs?.default?.url || thumbs?.high?.url || "";
}

interface RawVideoResource {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    channelId?: string;
    channelTitle?: string;
    publishedAt?: string;
    liveBroadcastContent?: "live" | "upcoming" | "none";
    thumbnails?: RawThumbnailSet;
  };
  contentDetails?: {
    duration?: string;
    regionRestriction?: {
      blocked?: string[];
      allowed?: string[];
    };
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
  };
  status?: {
    embeddable?: boolean;
  };
}

function mapVideoResource(item: RawVideoResource): VideoItem {
  const durationIso = item.contentDetails?.duration;
  return {
    id: item.id,
    title: item.snippet?.title ?? "Untitled Video",
    description: item.snippet?.description ?? "",
    thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
    channelId: item.snippet?.channelId ?? "",
    channelTitle: item.snippet?.channelTitle ?? "Unknown Channel",
    publishedAt: item.snippet?.publishedAt ?? "",
    durationIso,
    durationSeconds: parseIsoDurationSeconds(durationIso),
    viewCount: item.statistics?.viewCount ? Number(item.statistics.viewCount) : undefined,
    likeCount: item.statistics?.likeCount ? Number(item.statistics.likeCount) : undefined,
    liveBroadcastContent: item.snippet?.liveBroadcastContent ?? "none",
    embeddable: item.status?.embeddable ?? true,
    blockedRegions: item.contentDetails?.regionRestriction?.blocked,
    allowedRegions: item.contentDetails?.regionRestriction?.allowed
  };
}

async function attachChannelAvatars(videos: VideoItem[], apiKey: string): Promise<VideoItem[]> {
  const uniqueChannelIds = Array.from(new Set(videos.map((v) => v.channelId).filter(Boolean)));
  if (uniqueChannelIds.length === 0) return videos;

  const avatarMap = new Map<string, string>();
  const uncachedIds: string[] = [];

  for (const chId of uniqueChannelIds) {
    const cachedAvatar = getCached<string>(`ch:avatar:${chId}`);
    if (cachedAvatar !== null) {
      avatarMap.set(chId, cachedAvatar);
    } else {
      uncachedIds.push(chId);
    }
  }

  if (uncachedIds.length > 0) {
    try {
      const batch = uncachedIds.slice(0, 50);
      const data = await fetchYouTube<{
        items?: Array<{ id: string; snippet?: { thumbnails?: RawThumbnailSet } }>;
      }>(
        "channels",
        {
          part: "snippet",
          id: batch.join(",")
        },
        apiKey
      );
      for (const ch of data.items ?? []) {
        const avatarUrl = pickAvatarThumbnail(ch.snippet?.thumbnails);
        avatarMap.set(ch.id, avatarUrl);
        setCached(`ch:avatar:${ch.id}`, avatarUrl, 3600);
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return videos.map((video) => ({
    ...video,
    channelAvatarUrl: avatarMap.get(video.channelId) || video.channelAvatarUrl
  }));
}

export async function hydrateVideosByIds(ids: string[], apiKey: string): Promise<VideoItem[]> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean))).slice(0, 50);
  if (uniqueIds.length === 0) return [];

  const cacheKey = `videos:${uniqueIds.join(",")}`;
  const data = await fetchYouTube<{ items?: RawVideoResource[] }>(
    "videos",
    {
      part: "snippet,contentDetails,statistics,status",
      id: uniqueIds.join(",")
    },
    apiKey,
    cacheKey,
    1200
  );

  const byId = new Map<string, VideoItem>();
  for (const item of data.items ?? []) {
    byId.set(item.id, mapVideoResource(item));
  }
  const ordered = uniqueIds.map((id) => byId.get(id)).filter((v): v is VideoItem => Boolean(v));
  return attachChannelAvatars(ordered, apiKey);
}

export async function fetchVideoTopComments(
  videoId: string,
  apiKey: string,
  maxResults = 10
): Promise<string[]> {
  if (!videoId) return [];
  const cacheKey = `comments:v2:${videoId}:${maxResults}`;
  const cached = getCached<string[]>(cacheKey);
  if (cached) return cached;

  try {
    const data = await fetchYouTube<{
      items?: Array<{
        snippet?: {
          topLevelComment?: {
            snippet?: {
              authorDisplayName?: string;
              textDisplay?: string;
            };
          };
        };
      }>;
    }>(
      "commentThreads",
      {
        part: "snippet",
        videoId,
        order: "relevance",
        textFormat: "plainText",
        maxResults: String(maxResults)
      },
      apiKey,
      undefined,
      1800
    );

    const comments = (data.items ?? [])
      .map((item) => {
        const s = item.snippet?.topLevelComment?.snippet;
        const text = sanitizeUnicode((s?.textDisplay || "").replace(/\s+/g, " ").trim(), 180);
        if (!text) return "";
        const author = sanitizeUnicode((s?.authorDisplayName || "Viewer").trim(), 40);
        return `${author}: ${text}`;
      })
      .filter(Boolean);

    setCached(cacheKey, comments, 1800);
    return comments;
  } catch {
    // Comments may be disabled by uploader or restricted — non-fatal
    setCached(cacheKey, [], 600);
    return [];
  }
}

function getRecentDaysIso(days: number): string {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

export async function fetchFeed(params: {
  country: string;
  indiaState: string;
  categoryId: string;
  pageToken?: string;
  longForm?: boolean;
  apiKey: string;
}): Promise<{
  items: VideoItem[];
  nextPageToken?: string;
  mode: "trending" | "state_filtered" | "category_search" | "long_form";
}> {
  const country = getCountryOption(params.country).code;
  const effectiveState = isIndiaRegion(country) ? getIndiaStateOption(params.indiaState) : null;
  const category = getCategoryOption(params.categoryId);

  // 1. India State-specific feed (14-day rolling recency + viewCount)
  if (effectiveState && effectiveState.code !== "ALL") {
    const queryParts = [effectiveState.keyword, category.searchKeyword].filter(Boolean);
    const q = queryParts.join(" ");
    const publishedWindow = getRecentDaysIso(14).slice(0, 13); // hourly cache bucket
    const cacheKey = `feed:state:${country}:${effectiveState.code}:${category.id}:${params.longForm ? "long" : "all"}:${publishedWindow}:${params.pageToken ?? ""}`;

    const searchData = await fetchYouTube<{
      items?: Array<{ id?: { videoId?: string } }>;
      nextPageToken?: string;
    }>(
      "search",
      {
        part: "id",
        type: "video",
        regionCode: "IN",
        relevanceLanguage: effectiveState.language || undefined,
        q,
        order: "viewCount",
        publishedAfter: getRecentDaysIso(14),
        videoDuration: params.longForm ? "long" : undefined,
        maxResults: "24",
        pageToken: params.pageToken
      },
      params.apiKey,
      cacheKey,
      900
    );

    const videoIds = (searchData.items ?? []).map((i) => i.id?.videoId ?? "").filter(Boolean);
    const items = (await hydrateVideosByIds(videoIds, params.apiKey)).map((v) => ({
      ...v,
      reasonLabel: effectiveState.name
    }));
    return { items, nextPageToken: searchData.nextPageToken, mode: "state_filtered" };
  }

  // 2. Long-Form explicit mode uses videoDuration=long for rich 20m+ catalog
  if (params.longForm) {
    const countryOpt = getCountryOption(country);
    const q = category.searchKeyword || "documentary podcast deep dive";
    const cacheKey = `feed:long:${country}:${category.id}:${params.pageToken ?? ""}`;
    const searchData = await fetchYouTube<{
      items?: Array<{ id?: { videoId?: string } }>;
      nextPageToken?: string;
    }>(
      "search",
      {
        part: "id",
        type: "video",
        regionCode: country,
        relevanceLanguage: countryOpt.defaultLanguage,
        q,
        order: "viewCount",
        publishedAfter: getRecentDaysIso(30),
        videoDuration: "long",
        maxResults: "24",
        pageToken: params.pageToken
      },
      params.apiKey,
      cacheKey,
      900
    );
    const videoIds = (searchData.items ?? []).map((i) => i.id?.videoId ?? "").filter(Boolean);
    const items = await hydrateVideosByIds(videoIds, params.apiKey);
    return { items, nextPageToken: searchData.nextPageToken, mode: "long_form" };
  }

  // 3. Exact Country Trending (chart=mostPopular)
  try {
    const cacheKey = `feed:trending:${country}:${category.id}:${params.pageToken ?? ""}`;
    const trendingData = await fetchYouTube<{
      items?: RawVideoResource[];
      nextPageToken?: string;
    }>(
      "videos",
      {
        part: "snippet,contentDetails,statistics,status",
        chart: "mostPopular",
        regionCode: country,
        videoCategoryId: category.id !== "0" ? category.id : undefined,
        maxResults: "24",
        pageToken: params.pageToken
      },
      params.apiKey,
      cacheKey,
      900
    );

    const items = await attachChannelAvatars(
      (trendingData.items ?? []).map(mapVideoResource),
      params.apiKey
    );
    return {
      items,
      nextPageToken: trendingData.nextPageToken,
      mode: "trending"
    };
  } catch (err) {
    if (err instanceof YouTubeApiError && category.id !== "0" && (err.status === 400 || err.status === 404)) {
      const countryOpt = getCountryOption(country);
      const fallbackCacheKey = `feed:catsearch:${country}:${category.id}:${params.pageToken ?? ""}`;
      const searchData = await fetchYouTube<{
        items?: Array<{ id?: { videoId?: string } }>;
        nextPageToken?: string;
      }>(
        "search",
        {
          part: "id",
          type: "video",
          regionCode: country,
          relevanceLanguage: countryOpt.defaultLanguage,
          q: category.searchKeyword || category.label,
          order: "viewCount",
          publishedAfter: getRecentDaysIso(14),
          maxResults: "24",
          pageToken: params.pageToken
        },
        params.apiKey,
        fallbackCacheKey,
        900
      );

      const videoIds = (searchData.items ?? []).map((i) => i.id?.videoId ?? "").filter(Boolean);
      const items = await hydrateVideosByIds(videoIds, params.apiKey);
      return { items, nextPageToken: searchData.nextPageToken, mode: "category_search" };
    }
    throw err;
  }
}

export async function fetchWorldTrending(params: {
  categoryId: string;
  pageTokens?: Record<string, string>;
  longForm?: boolean;
  apiKey: string;
}): Promise<{
  items: VideoItem[];
  nextPageTokens: Record<string, string>;
}> {
  const category = getCategoryOption(params.categoryId);

  if (params.longForm) {
    const q = category.searchKeyword || "documentary science interview";
    const results = await Promise.allSettled(
      WORLD_REGIONS.map((region) =>
        searchVideos({
          q,
          country: region,
          indiaState: "ALL",
          duration: "long",
          order: "viewCount",
          pageToken: params.pageTokens?.[region],
          maxResults: 6,
          apiKey: params.apiKey
        }).then((res) => ({ region, ...res }))
      )
    );

    const buckets: VideoItem[][] = [];
    const nextTokens: Record<string, string> = {};
    for (const r of results) {
      if (r.status === "fulfilled" && r.value.items.length > 0) {
        if (r.value.nextPageToken) nextTokens[r.value.region] = r.value.nextPageToken;
        buckets.push(
          r.value.items.map((v) => ({
            ...v,
            sourceCountry: r.value.region,
            reasonLabel: r.value.region
          }))
        );
      }
    }
    return { items: interleaveAndDedupe(buckets), nextPageTokens: nextTokens };
  }

  const results = await Promise.allSettled(
    WORLD_REGIONS.map(async (region) => {
      const token = params.pageTokens?.[region];
      const cacheKey = `world:${region}:${category.id}:${token ?? ""}`;
      try {
        const data = await fetchYouTube<{
          items?: RawVideoResource[];
          nextPageToken?: string;
        }>(
          "videos",
          {
            part: "snippet,contentDetails,statistics,status",
            chart: "mostPopular",
            regionCode: region,
            videoCategoryId: category.id !== "0" ? category.id : undefined,
            maxResults: "8",
            pageToken: token
          },
          params.apiKey,
          cacheKey,
          1800
        );
        const mapped = (data.items ?? []).map((raw) => ({
          ...mapVideoResource(raw),
          sourceCountry: region,
          reasonLabel: region
        }));
        return { region, items: mapped, nextPageToken: data.nextPageToken };
      } catch (err) {
        if (err instanceof YouTubeApiError && category.id !== "0" && (err.status === 400 || err.status === 404)) {
          const fallback = await fetchYouTube<{
            items?: RawVideoResource[];
            nextPageToken?: string;
          }>(
            "videos",
            {
              part: "snippet,contentDetails,statistics,status",
              chart: "mostPopular",
              regionCode: region,
              maxResults: "8",
              pageToken: token
            },
            params.apiKey,
            `world:${region}:0:${token ?? ""}`,
            1800
          );
          const mapped = (fallback.items ?? []).map((raw) => ({
            ...mapVideoResource(raw),
            sourceCountry: region,
            reasonLabel: region
          }));
          return { region, items: mapped, nextPageToken: fallback.nextPageToken };
        }
        throw err;
      }
    })
  );

  const buckets: VideoItem[][] = [];
  const nextTokens: Record<string, string> = {};
  for (const r of results) {
    if (r.status === "fulfilled" && r.value.items.length > 0) {
      if (r.value.nextPageToken) nextTokens[r.value.region] = r.value.nextPageToken;
      buckets.push(r.value.items);
    }
  }

  const merged = interleaveAndDedupe(buckets);
  const hydrated = await attachChannelAvatars(merged, params.apiKey);
  return { items: hydrated, nextPageTokens: nextTokens };
}

export async function fetchForYouFeed(params: {
  country: string;
  indiaState: string;
  topics: string[];
  followedChannelIds: string[];
  onlyFollowed?: boolean;
  longForm?: boolean;
  topicPageTokens?: Record<string, string>;
  fallbackPageToken?: string;
  apiKey: string;
}): Promise<{
  items: VideoItem[];
  personalized: boolean;
  nextTopicPageTokens: Record<string, string>;
  nextFallbackPageToken?: string;
}> {
  const country = getCountryOption(params.country).code;
  const uniqueChannels = Array.from(new Set(params.followedChannelIds.filter(Boolean))).slice(0, 6);
  const uniqueTopics = Array.from(new Set(params.topics.map((t) => t.trim()).filter(Boolean))).slice(0, 2);

  const buckets: VideoItem[][] = [];
  const nextTopicPageTokens: Record<string, string> = {};
  const isInitialLoad =
    Object.keys(params.topicPageTokens ?? {}).length === 0 && !params.fallbackPageToken;

  if (uniqueChannels.length > 0 && isInitialLoad) {
    try {
      const channelsData = await fetchYouTube<{ items?: RawChannelResource[] }>(
        "channels",
        {
          part: "contentDetails",
          id: uniqueChannels.join(",")
        },
        params.apiKey,
        `channels:uploads:${uniqueChannels.join(",")}`,
        1800
      );

      const uploadIds = (channelsData.items ?? [])
        .map((c) => c.contentDetails?.relatedPlaylists?.uploads)
        .filter((id): id is string => Boolean(id));

      const uploadLists = await Promise.allSettled(
        uploadIds.map((plId) => fetchPlaylistItems(plId, params.apiKey, undefined, 6))
      );

      const followedVideos: VideoItem[] = [];
      for (const res of uploadLists) {
        if (res.status === "fulfilled") {
          for (const item of res.value.items) {
            followedVideos.push({ ...item, reasonLabel: "From Followed" });
          }
        }
      }
      followedVideos.sort(
        (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
      );
      if (followedVideos.length > 0) {
        buckets.push(followedVideos);
      }
    } catch {
      // Non-fatal
    }
  }

  if (params.onlyFollowed) {
    return {
      items: dedupeVideos(buckets.flat()),
      personalized: true,
      nextTopicPageTokens: {},
      nextFallbackPageToken: undefined
    };
  }

  if (uniqueTopics.length > 0) {
    const topicResults = await Promise.allSettled(
      uniqueTopics.map((topic) =>
        searchVideos({
          q: topic,
          country,
          indiaState: params.indiaState,
          duration: params.longForm ? "long" : "any",
          order: "relevance",
          pageToken: params.topicPageTokens?.[topic],
          maxResults: 12,
          apiKey: params.apiKey
        }).then((res) => ({ topic, ...res }))
      )
    );

    for (const res of topicResults) {
      if (res.status === "fulfilled" && res.value.items.length > 0) {
        if (res.value.nextPageToken) {
          nextTopicPageTokens[res.value.topic] = res.value.nextPageToken;
        }
        const label = `Matched: ${res.value.topic}`;
        buckets.push(res.value.items.map((v) => ({ ...v, reasonLabel: label })));
      }
    }
  }

  if (buckets.length === 0) {
    const trending = await fetchFeed({
      country,
      indiaState: params.indiaState,
      categoryId: "0",
      pageToken: params.fallbackPageToken,
      longForm: params.longForm,
      apiKey: params.apiKey
    });
    return {
      items: trending.items.map((v) => ({
        ...v,
        reasonLabel: v.reasonLabel || `Trending in ${country}`
      })),
      personalized: false,
      nextTopicPageTokens: {},
      nextFallbackPageToken: trending.nextPageToken
    };
  }

  return {
    items: interleaveAndDedupe(buckets).slice(0, 32),
    personalized: true,
    nextTopicPageTokens,
    nextFallbackPageToken: undefined
  };
}

function interleaveAndDedupe(buckets: VideoItem[][]): VideoItem[] {
  if (buckets.length === 0) return [];
  const interleaved: VideoItem[] = [];
  const maxLen = Math.max(...buckets.map((b) => b.length));
  for (let i = 0; i < maxLen; i += 1) {
    for (const bucket of buckets) {
      if (bucket[i]) interleaved.push(bucket[i]);
    }
  }
  return dedupeVideos(interleaved);
}

function dedupeVideos(videos: VideoItem[]): VideoItem[] {
  const seen = new Set<string>();
  const out: VideoItem[] = [];
  for (const v of videos) {
    if (!seen.has(v.id)) {
      seen.add(v.id);
      out.push(v);
    }
  }
  return out;
}

export async function searchVideos(params: {
  q: string;
  country: string;
  indiaState: string;
  duration?: string;
  order?: string;
  eventType?: string;
  pageToken?: string;
  maxResults?: number;
  apiKey: string;
}): Promise<{ items: VideoItem[]; nextPageToken?: string }> {
  const country = getCountryOption(params.country).code;
  const effectiveState = isIndiaRegion(country) ? getIndiaStateOption(params.indiaState) : null;

  let effectiveQuery = params.q.trim();
  let relevanceLanguage: string | undefined;

  if (effectiveState && effectiveState.code !== "ALL") {
    relevanceLanguage = effectiveState.language || undefined;
    if (effectiveState.keyword && !effectiveQuery.toLowerCase().includes(effectiveState.name.toLowerCase())) {
      effectiveQuery = `${effectiveQuery} ${effectiveState.name}`.trim();
    }
  }

  const maxRes = String(params.maxResults ?? 24);
  const cacheKey = `search:${country}:${effectiveState?.code ?? "NONE"}:${effectiveQuery}:${params.duration ?? "any"}:${params.order ?? "relevance"}:${params.eventType ?? "none"}:${maxRes}:${params.pageToken ?? ""}`;

  const searchData = await fetchYouTube<{
    items?: Array<{ id?: { videoId?: string } }>;
    nextPageToken?: string;
  }>(
    "search",
    {
      part: "id",
      type: "video",
      q: effectiveQuery,
      regionCode: country,
      relevanceLanguage,
      videoDuration:
        params.duration && ["short", "medium", "long"].includes(params.duration)
          ? params.duration
          : undefined,
      order:
        params.order && ["relevance", "date", "viewCount", "rating"].includes(params.order)
          ? params.order
          : "relevance",
      eventType: params.eventType === "live" ? "live" : undefined,
      maxResults: maxRes,
      pageToken: params.pageToken
    },
    params.apiKey,
    cacheKey,
    600
  );

  const ids = (searchData.items ?? []).map((i) => i.id?.videoId ?? "").filter(Boolean);
  const items = await hydrateVideosByIds(ids, params.apiKey);
  return { items, nextPageToken: searchData.nextPageToken };
}

export async function fetchSearchSuggestions(query: string, country: string): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  const gl = getCountryOption(country).code;
  const cacheKey = `suggest:${gl}:${q.toLowerCase()}`;
  const hit = getCached<string[]>(cacheKey);
  if (hit) return hit;

  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&gl=${encodeURIComponent(gl)}&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500)
    });
    if (!res.ok) return [];
    const json = (await res.json()) as [string, string[]];
    const suggestions = Array.isArray(json?.[1]) ? json[1].slice(0, 8) : [];
    setCached(cacheKey, suggestions, 900);
    return suggestions;
  } catch {
    return [];
  }
}

interface RawChannelResource {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    thumbnails?: RawThumbnailSet;
  };
  statistics?: {
    subscriberCount?: string;
    videoCount?: string;
    viewCount?: string;
  };
  contentDetails?: {
    relatedPlaylists?: {
      uploads?: string;
    };
  };
  brandingSettings?: {
    image?: {
      bannerExternalUrl?: string;
    };
  };
}

function mapChannelResource(item: RawChannelResource): ChannelItem {
  return {
    id: item.id,
    title: item.snippet?.title ?? "Unknown Channel",
    description: item.snippet?.description ?? "",
    customUrl: item.snippet?.customUrl,
    thumbnailUrl: pickAvatarThumbnail(item.snippet?.thumbnails),
    bannerUrl: item.brandingSettings?.image?.bannerExternalUrl,
    subscriberCount: item.statistics?.subscriberCount ? Number(item.statistics.subscriberCount) : undefined,
    videoCount: item.statistics?.videoCount ? Number(item.statistics.videoCount) : undefined,
    viewCount: item.statistics?.viewCount ? Number(item.statistics.viewCount) : undefined,
    uploadsPlaylistId: item.contentDetails?.relatedPlaylists?.uploads
  };
}

export async function fetchVideoDetails(videoId: string, apiKey: string): Promise<{
  video: VideoItem;
  channel: ChannelItem | null;
  moreFromChannel: VideoItem[];
  relatedVideos: VideoItem[];
}> {
  const [video] = await hydrateVideosByIds([videoId], apiKey);
  if (!video) {
    throw new YouTubeApiError("Video not found or unavailable.", 404, "VIDEO_NOT_FOUND");
  }

  let channel: ChannelItem | null = null;
  let moreFromChannel: VideoItem[] = [];
  let relatedVideos: VideoItem[] = [];

  const topicQuery = extractVideoKeywords(video.title, 3).join(" ");

  const [channelRes, relatedRes] = await Promise.allSettled([
    video.channelId
      ? fetchYouTube<{ items?: RawChannelResource[] }>(
          "channels",
          {
            part: "snippet,statistics,contentDetails",
            id: video.channelId
          },
          apiKey,
          `channel:meta:${video.channelId}`,
          1800
        )
      : Promise.resolve({ items: [] as RawChannelResource[] }),
    topicQuery
      ? searchVideos({
          q: topicQuery,
          country: "IN",
          indiaState: "ALL",
          order: "relevance",
          maxResults: 10,
          apiKey
        })
      : Promise.resolve({ items: [] as VideoItem[] })
  ]);

  if (channelRes.status === "fulfilled" && channelRes.value.items?.[0]) {
    channel = mapChannelResource(channelRes.value.items[0]);
    if (channel.uploadsPlaylistId) {
      const uploads = await fetchPlaylistItems(channel.uploadsPlaylistId, apiKey, undefined, 13);
      moreFromChannel = uploads.items.filter((item) => item.id !== video.id).slice(0, 12);
    }
  }

  if (relatedRes.status === "fulfilled") {
    relatedVideos = relatedRes.value.items.filter((item) => item.id !== video.id).slice(0, 10);
  }

  return { video, channel, moreFromChannel, relatedVideos };
}

export async function fetchChannelPage(channelId: string, apiKey: string, pageToken?: string): Promise<{
  channel: ChannelItem;
  videos: VideoItem[];
  playlists: PlaylistItem[];
  nextPageToken?: string;
}> {
  const channelData = await fetchYouTube<{ items?: RawChannelResource[] }>(
    "channels",
    {
      part: "snippet,statistics,contentDetails,brandingSettings",
      id: channelId
    },
    apiKey,
    `channel:full:${channelId}`,
    1800
  );

  const raw = channelData.items?.[0];
  if (!raw) {
    throw new YouTubeApiError("Channel not found.", 404, "CHANNEL_NOT_FOUND");
  }
  const channel = mapChannelResource(raw);

  const [uploadsRes, playlistsRes] = await Promise.all([
    channel.uploadsPlaylistId
      ? fetchPlaylistItems(channel.uploadsPlaylistId, apiKey, pageToken, 24)
      : Promise.resolve({ items: [] as VideoItem[], nextPageToken: undefined }),
    pageToken
      ? Promise.resolve([] as PlaylistItem[])
      : fetchChannelPlaylists(channelId, apiKey)
  ]);

  return {
    channel,
    videos: uploadsRes.items,
    playlists: playlistsRes,
    nextPageToken: uploadsRes.nextPageToken
  };
}

async function fetchChannelPlaylists(channelId: string, apiKey: string): Promise<PlaylistItem[]> {
  const data = await fetchYouTube<{
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        description?: string;
        channelId?: string;
        channelTitle?: string;
        thumbnails?: RawThumbnailSet;
      };
      contentDetails?: { itemCount?: number };
    }>;
  }>(
    "playlists",
    {
      part: "snippet,contentDetails",
      channelId,
      maxResults: "12"
    },
    apiKey,
    `channel:playlists:${channelId}`,
    1800
  );

  return (data.items ?? []).map((item) => ({
    id: item.id,
    title: item.snippet?.title ?? "Untitled Playlist",
    description: item.snippet?.description ?? "",
    thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
    channelId: item.snippet?.channelId ?? channelId,
    channelTitle: item.snippet?.channelTitle ?? "",
    itemCount: item.contentDetails?.itemCount
  }));
}

export async function fetchPlaylistPage(playlistId: string, apiKey: string, pageToken?: string): Promise<{
  playlist: PlaylistItem;
  items: VideoItem[];
  nextPageToken?: string;
}> {
  const meta = await fetchYouTube<{
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        description?: string;
        channelId?: string;
        channelTitle?: string;
        thumbnails?: RawThumbnailSet;
      };
      contentDetails?: { itemCount?: number };
    }>;
  }>(
    "playlists",
    {
      part: "snippet,contentDetails",
      id: playlistId
    },
    apiKey,
    `playlist:meta:${playlistId}`,
    1800
  );

  const raw = meta.items?.[0];
  if (!raw) {
    throw new YouTubeApiError("Playlist not found.", 404, "PLAYLIST_NOT_FOUND");
  }

  const playlist: PlaylistItem = {
    id: raw.id,
    title: raw.snippet?.title ?? "Untitled Playlist",
    description: raw.snippet?.description ?? "",
    thumbnailUrl: pickThumbnail(raw.snippet?.thumbnails),
    channelId: raw.snippet?.channelId ?? "",
    channelTitle: raw.snippet?.channelTitle ?? "",
    itemCount: raw.contentDetails?.itemCount
  };

  const itemsRes = await fetchPlaylistItems(playlistId, apiKey, pageToken, 24);
  return { playlist, items: itemsRes.items, nextPageToken: itemsRes.nextPageToken };
}

async function fetchPlaylistItems(
  playlistId: string,
  apiKey: string,
  pageToken?: string,
  maxResults = 24
): Promise<{ items: VideoItem[]; nextPageToken?: string }> {
  const data = await fetchYouTube<{
    items?: Array<{
      contentDetails?: { videoId?: string };
      snippet?: { resourceId?: { videoId?: string } };
    }>;
    nextPageToken?: string;
  }>(
    "playlistItems",
    {
      part: "snippet,contentDetails",
      playlistId,
      maxResults: String(maxResults),
      pageToken
    },
    apiKey,
    `playlist:items:${playlistId}:${maxResults}:${pageToken ?? ""}`,
    900
  );

  const ids = (data.items ?? [])
    .map((item) => item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || "")
    .filter(Boolean);

  const items = await hydrateVideosByIds(ids, apiKey);
  return { items, nextPageToken: data.nextPageToken };
}
