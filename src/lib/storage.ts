import { isIndiaRegion } from "@/lib/regions";
import type {
  BlockedChannel,
  FollowedChannel,
  RegionPreference,
  UnslopSettings,
  VideoItem
} from "@/types/youtube";

export const DEFAULT_UNSLOP_SETTINGS: UnslopSettings = {
  hideShorts: true,
  hideClickbait: true,
  hideRegionBlocked: false,
  focusMode: false,
  pauseHistory: false,
  longFormOnly: false
};

const KEYS = {
  region: "mytube:region",
  unslop: "mytube:unslop",
  watchLater: "mytube:watch_later",
  playQueue: "mytube:play_queue",
  history: "mytube:history",
  followed: "mytube:followed_channels",
  blocked: "mytube:blocked_channels",
  interests: "mytube:interests",
  searchHistory: "mytube:search_history",
  sidebarCollapsed: "mytube:sidebar_collapsed"
} as const;

export const STORAGE_EVENT = "mytube:storage";

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(STORAGE_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function getRegionPreference(): RegionPreference {
  const saved = readJson<RegionPreference>(KEYS.region, {
    country: "IN",
    indiaState: "ALL"
  });
  return {
    country: saved.country || "IN",
    indiaState: isIndiaRegion(saved.country || "IN") ? saved.indiaState || "ALL" : "ALL"
  };
}

export function saveRegionPreference(pref: RegionPreference): RegionPreference {
  const normalized: RegionPreference = {
    country: pref.country.toUpperCase(),
    indiaState: isIndiaRegion(pref.country) ? pref.indiaState.toUpperCase() : "ALL"
  };
  writeJson(KEYS.region, normalized);
  return normalized;
}

export function getUnslopSettings(): UnslopSettings {
  return { ...DEFAULT_UNSLOP_SETTINGS, ...readJson<Partial<UnslopSettings>>(KEYS.unslop, {}) };
}

export function saveUnslopSettings(settings: UnslopSettings): void {
  writeJson(KEYS.unslop, settings);
}

export function getWatchLater(): VideoItem[] {
  return readJson<VideoItem[]>(KEYS.watchLater, []);
}

export function toggleWatchLater(video: VideoItem): { items: VideoItem[]; saved: boolean } {
  const current = getWatchLater();
  const exists = current.some((item) => item.id === video.id);
  const next = exists ? current.filter((item) => item.id !== video.id) : [video, ...current];
  writeJson(KEYS.watchLater, next);
  return { items: next, saved: !exists };
}

export function getPlayQueue(): VideoItem[] {
  return readJson<VideoItem[]>(KEYS.playQueue, []);
}

export function togglePlayQueue(video: VideoItem): { items: VideoItem[]; queued: boolean } {
  const current = getPlayQueue();
  const exists = current.some((item) => item.id === video.id);
  const next = exists
    ? current.filter((item) => item.id !== video.id)
    : [...current, video].slice(0, 50);
  writeJson(KEYS.playQueue, next);
  return { items: next, queued: !exists };
}

export function removeFromPlayQueue(videoId: string): VideoItem[] {
  const next = getPlayQueue().filter((item) => item.id !== videoId);
  writeJson(KEYS.playQueue, next);
  return next;
}

export function movePlayQueueItem(fromIndex: number, toIndex: number): VideoItem[] {
  const current = [...getPlayQueue()];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= current.length ||
    toIndex >= current.length ||
    fromIndex === toIndex
  ) {
    return current;
  }
  const [moved] = current.splice(fromIndex, 1);
  current.splice(toIndex, 0, moved);
  writeJson(KEYS.playQueue, current);
  return current;
}

export function clearPlayQueue(): void {
  writeJson(KEYS.playQueue, []);
}

export function getWatchHistory(): VideoItem[] {
  return readJson<VideoItem[]>(KEYS.history, []);
}

export function recordWatchHistory(video: VideoItem): void {
  if (getUnslopSettings().pauseHistory) return;
  const current = getWatchHistory().filter((item) => item.id !== video.id);
  writeJson(KEYS.history, [video, ...current].slice(0, 60));
}

export function clearWatchHistory(): void {
  writeJson(KEYS.history, []);
}

export function getFollowedChannels(): FollowedChannel[] {
  return readJson<FollowedChannel[]>(KEYS.followed, []);
}

export function toggleFollowChannel(channel: {
  id: string;
  title: string;
  thumbnailUrl?: string;
}): { items: FollowedChannel[]; following: boolean } {
  const current = getFollowedChannels();
  const exists = current.some((item) => item.id === channel.id);
  const next = exists
    ? current.filter((item) => item.id !== channel.id)
    : [
        {
          id: channel.id,
          title: channel.title,
          thumbnailUrl: channel.thumbnailUrl ?? "",
          followedAt: new Date().toISOString()
        },
        ...current
      ];
  writeJson(KEYS.followed, next);
  return { items: next, following: !exists };
}

export function getBlockedChannels(): BlockedChannel[] {
  return readJson<BlockedChannel[]>(KEYS.blocked, []);
}

export function blockChannel(channel: { id: string; title: string }): BlockedChannel[] {
  const current = getBlockedChannels().filter((item) => item.id !== channel.id);
  const next = [{ id: channel.id, title: channel.title, blockedAt: new Date().toISOString() }, ...current];
  writeJson(KEYS.blocked, next);
  return next;
}

export function unblockChannel(channelId: string): BlockedChannel[] {
  const next = getBlockedChannels().filter((item) => item.id !== channelId);
  writeJson(KEYS.blocked, next);
  return next;
}

export function getInterests(): string[] {
  return readJson<string[]>(KEYS.interests, []);
}

export function toggleInterest(topic: string): string[] {
  const current = getInterests();
  const exists = current.includes(topic);
  const next = exists ? current.filter((t) => t !== topic) : [...current, topic];
  writeJson(KEYS.interests, next);
  return next;
}

export function getSearchHistory(): string[] {
  return readJson<string[]>(KEYS.searchHistory, []);
}

export function recordSearchQuery(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return getSearchHistory();
  const current = getSearchHistory().filter(
    (item) => item.toLowerCase() !== trimmed.toLowerCase()
  );
  const next = [trimmed, ...current].slice(0, 10);
  writeJson(KEYS.searchHistory, next);
  return next;
}

export function removeSearchQuery(query: string): string[] {
  const next = getSearchHistory().filter((item) => item !== query);
  writeJson(KEYS.searchHistory, next);
  return next;
}

export function clearSearchHistory(): void {
  writeJson(KEYS.searchHistory, []);
}

export function getSidebarCollapsed(): boolean {
  return readJson<boolean>(KEYS.sidebarCollapsed, false);
}

export function saveSidebarCollapsed(collapsed: boolean): void {
  writeJson(KEYS.sidebarCollapsed, collapsed);
}
