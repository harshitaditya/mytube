"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  blockChannel,
  getBlockedChannels,
  getFollowedChannels,
  getRegionPreference,
  getUnslopSettings,
  getWatchHistory,
  getWatchLater,
  STORAGE_EVENT,
  toggleFollowChannel,
  toggleWatchLater,
  unblockChannel
} from "@/lib/storage";
import { DEFAULT_UNSLOP_SETTINGS } from "@/lib/unslop";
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
  const [history, setHistory] = useState<VideoItem[]>([]);
  const [followed, setFollowed] = useState<FollowedChannel[]>([]);
  const [blocked, setBlocked] = useState<BlockedChannel[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const syncAll = useCallback(() => {
    setRegion(getRegionPreference());
    setUnslop(getUnslopSettings());
    setWatchLater(getWatchLater());
    setHistory(getWatchHistory());
    setFollowed(getFollowedChannels());
    setBlocked(getBlockedChannels());
    setHydrated(true);
  }, []);

  useEffect(() => {
    syncAll();
    window.addEventListener(STORAGE_EVENT, syncAll);
    return () => window.removeEventListener(STORAGE_EVENT, syncAll);
  }, [syncAll]);

  const savedIds = useMemo(() => new Set(watchLater.map((v) => v.id)), [watchLater]);
  const followedIds = useMemo(() => new Set(followed.map((c) => c.id)), [followed]);
  const blockedIds = useMemo(() => new Set(blocked.map((c) => c.id)), [blocked]);

  const handleToggleWatchLater = useCallback((video: VideoItem) => {
    const res = toggleWatchLater(video);
    setWatchLater(res.items);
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

  return {
    hydrated,
    region,
    unslop,
    watchLater,
    history,
    followed,
    blocked,
    savedIds,
    followedIds,
    blockedIds,
    handleToggleWatchLater,
    handleToggleFollow,
    handleBlockChannel,
    handleUnblockChannel
  };
}
