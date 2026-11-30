import { parseIsoDurationSeconds } from "@/lib/format";
import {
  getCategoryOption,
  getCountryOption,
  getIndiaStateOption,
  isIndiaRegion
} from "@/lib/regions";
import type { ChannelItem, PlaylistItem, VideoItem } from "@/types/youtube";

const YT_BASE = "https://www.googleapis.com/youtube/v3";
const MAX_CACHE_ENTRIES = 300;

interface CacheEntry {
  expiresAt: number;
  data: unknown;
}

const memoryCache = new Map<string, CacheEntry>();

export class YouTubeApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = "YT_API_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function resolveApiKey(headerKey?: string | null): string {
  const key = headerKey?.trim() || process.env.YOUTUBE_API_KEY?.trim() || "";
  if (!key) {
    throw new YouTubeApiError(
      "Missing YouTube API key. Add YOUTUBE_API_KEY in Railway Variables / .env.local or save a personal key in Library -> API Settings.",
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
        "YouTube API daily quota exceeded. Try again later or set your own YouTube API key in Library -> API Settings.",
        429,
        "QUOTA_EXCEEDED"
      );
    }
    if (reason === "keyInvalid" || response.status === 401) {
      throw new YouTubeApiError("Invalid YouTube API key.", 401, "INVALID_API_KEY");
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
      // Non-fatal: cards render initials fallback if avatar batch fails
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

export async function fetchFeed(params: {
  country: string;
  indiaState: string;
  categoryId: string;
  pageToken?: string;
  apiKey: string;
}): Promise<{
  items: VideoItem[];
  nextPageToken?: string;
  mode: "trending" | "state_filtered" | "category_search";
}> {
  const country = getCountryOption(params.country).code;
  const effectiveState = isIndiaRegion(country) ? getIndiaStateOption(params.indiaState) : null;
  const category = getCategoryOption(params.categoryId);

  if (effectiveState && effectiveState.code !== "ALL") {
    const queryParts = [effectiveState.keyword, category.searchKeyword].filter(Boolean);
    const q = queryParts.join(" ");
    const cacheKey = `feed:state:${country}:${effectiveState.code}:${category.id}:${params.pageToken ?? ""}`;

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
        order: "relevance",
        maxResults: "24",
        pageToken: params.pageToken
      },
      params.apiKey,
      cacheKey,
      900
    );

    const videoIds = (searchData.items ?? []).map((i) => i.id?.videoId ?? "").filter(Boolean);
    const items = await hydrateVideosByIds(videoIds, params.apiKey);
    return { items, nextPageToken: searchData.nextPageToken, mode: "state_filtered" };
  }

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

export async function searchVideos(params: {
  q: string;
  country: string;
  indiaState: string;
  duration?: string;
  order?: string;
  eventType?: string;
  pageToken?: string;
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

  const cacheKey = `search:${country}:${effectiveState?.code ?? "NONE"}:${effectiveQuery}:${params.duration ?? "any"}:${params.order ?? "relevance"}:${params.eventType ?? "none"}:${params.pageToken ?? ""}`;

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
      maxResults: "24",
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
}> {
  const [video] = await hydrateVideosByIds([videoId], apiKey);
  if (!video) {
    throw new YouTubeApiError("Video not found or unavailable.", 404, "VIDEO_NOT_FOUND");
  }

  let channel: ChannelItem | null = null;
  let moreFromChannel: VideoItem[] = [];

  if (video.channelId) {
    const channelData = await fetchYouTube<{ items?: RawChannelResource[] }>(
      "channels",
      {
        part: "snippet,statistics,contentDetails",
        id: video.channelId
      },
      apiKey,
      `channel:meta:${video.channelId}`,
      1800
    );

    if (channelData.items?.[0]) {
      channel = mapChannelResource(channelData.items[0]);
      if (channel.uploadsPlaylistId) {
        const uploads = await fetchPlaylistItems(channel.uploadsPlaylistId, apiKey, undefined, 13);
        moreFromChannel = uploads.items.filter((item) => item.id !== video.id).slice(0, 12);
      }
    }
  }

  return { video, channel, moreFromChannel };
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
