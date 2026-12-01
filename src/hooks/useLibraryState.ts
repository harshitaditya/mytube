"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  blockChannel,
  clearPlayQueue,
  DEFAULT_UNSLOP_SETTINGS,
  getBlockedChannels,
  getFollowedChannels,
  getInterests,
  getPlayQueue,
  getRegionPreference,
  getSearchHistory,
  getSidebarCollapsed,
  getUnslopSettings,
  getWatchHistory,
  getWatchLater,
  movePlayQueueItem,
  removeFromPlayQueue,
  removeSearchQuery,
  saveSidebarCollapsed,
  saveUnslopSettings,
  STORAGE_EVENT,
  toggleFollowChannel,
  toggleInterest,
  togglePlayQueue,
  toggleWatchLater,
  unblockChannel
} from "@/lib/storage";
import { buildTasteSignals } from "@/lib/taste";
import type {
  BlockedChannel,
  FollowedChannel,
  RegionPreference,
  UnslopSettings,
  VideoItem
} from "@/types/youtube";

export function useLibraryState() {
  const [region, setRegion] = useState<RegionPreference>({ country: "IN", indiaState: "ALL" });
  const [unslop, setUnslop] = useState<UnslopSettings>(DEFAULT_UNSLOP_SETTINGS);
  const [watchLater, setWatchLater] = useState<VideoItem[]>([]);
  const [playQueue, setPlayQueue] = useState<VideoItem[]>([]);
  const [history, setHistory] = useState<VideoItem[]>([]);
  const [followed, setFollowed] = useState<FollowedChannel[]>([]);
  const [blocked, setBlocked] = useState<BlockedChannel[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const syncAll = useCallback(() => {
    setRegion(getRegionPreference());
    setUnslop(getUnslopSettings());
    setWatchLater(getWatchLater());
    setPlayQueue(getPlayQueue());
    setHistory(getWatchHistory());
    setFollowed(getFollowedChannels());
    setBlocked(getBlockedChannels());
    setInterests(getInterests());
    setSearchHistory(getSearchHistory());
    setSidebarCollapsed(getSidebarCollapsed());
    setHydrated(true);
  }, []);

  useEffect(() => {
    syncAll();
    window.addEventListener(STORAGE_EVENT, syncAll);
    return () => window.removeEventListener(STORAGE_EVENT, syncAll);
  }, [syncAll]);

  const savedIds = useMemo(() => new Set(watchLater.map((v) => v.id)), [watchLater]);
  const queuedIds = useMemo(() => new Set(playQueue.map((v) => v.id)), [playQueue]);
  const followedIds = useMemo(() => new Set(followed.map((c) => c.id)), [followed]);
  const blockedIds = useMemo(() => new Set(blocked.map((c) => c.id)), [blocked]);

  const tasteSignals = useMemo(
    () => buildTasteSignals({ history, searchHistory, interests, followed }),
    [history, searchHistory, interests, followed]
  );

  const handleToggleWatchLater = useCallback((video: VideoItem) => {
    const res = toggleWatchLater(video);
    setWatchLater(res.items);
  }, []);

  const handleToggleQueue = useCallback((video: VideoItem) => {
    const res = togglePlayQueue(video);
    setPlayQueue(res.items);
  }, []);

  const handleRemoveFromQueue = useCallback((videoId: string) => {
    const next = removeFromPlayQueue(videoId);
    setPlayQueue(next);
  }, []);

  const handleMoveQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    const next = movePlayQueueItem(fromIndex, toIndex);
    setPlayQueue(next);
  }, []);

  const handleClearQueue = useCallback(() => {
    clearPlayQueue();
    setPlayQueue([]);
  }, []);

  const handleToggleFollow = useCallback(
    (channel: { id: string; title: string; thumbnailUrl?: string }) => {
      const res = toggleFollowChannel(channel);
      setFollowed(res.items);
    },
    []
  );

  const handleBlockChannel = useCallback((channel: { id: string; title: string }) => {
    const next = blockChannel(channel);
    setBlocked(next);
  }, []);

  const handleUnblockChannel = useCallback((channelId: string) => {
    const next = unblockChannel(channelId);
    setBlocked(next);
  }, []);

  const handleToggleInterest = useCallback((topic: string) => {
    const next = toggleInterest(topic);
    setInterests(next);
  }, []);

  const handleRemoveSearchQuery = useCallback((q: string) => {
    const next = removeSearchQuery(q);
    setSearchHistory(next);
  }, []);

  const handleToggleSidebar = useCallback(() => {
    const next = !getSidebarCollapsed();
    saveSidebarCollapsed(next);
    setSidebarCollapsed(next);
  }, []);

  const handleToggleUnslopSetting = useCallback((key: keyof UnslopSettings) => {
    const current = getUnslopSettings();
    const next = { ...current, [key]: !current[key] };
    saveUnslopSettings(next);
    setUnslop(next);
  }, []);

  return {
    hydrated,
    region,
    unslop,
    watchLater,
    playQueue,
    history,
    followed,
    blocked,
    interests,
    searchHistory,
    sidebarCollapsed,
    savedIds,
    queuedIds,
    followedIds,
    blockedIds,
    tasteSignals,
    handleToggleWatchLater,
    handleToggleQueue,
    handleRemoveFromQueue,
    handleMoveQueueItem,
    handleClearQueue,
    handleToggleFollow,
    handleBlockChannel,
    handleUnblockChannel,
    handleToggleInterest,
    handleRemoveSearchQuery,
    handleToggleSidebar,
    handleToggleUnslopSetting
  };
}
