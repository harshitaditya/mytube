import type { UnslopSettings, VideoItem } from "@/types/youtube";

export const DEFAULT_UNSLOP_SETTINGS: UnslopSettings = {
  hideShorts: true,
  hideClickbait: true,
  hideRegionBlocked: false,
  focusMode: false,
  pauseHistory: false,
  longFormOnly: false
};

const SLOP_PHRASE_PATTERN =
  /\b(you won'?t believe|1000%\s*real|gone wrong!+|must watch before deleted|shocking truth revealed)\b/i;

export function isLikelyShort(video: VideoItem): boolean {
  if (video.liveBroadcastContent === "live") return false;
  if (video.durationSeconds !== undefined && video.durationSeconds > 0 && video.durationSeconds <= 65) {
    return true;
  }
  return /#shorts?\b/i.test(video.title);
}

export function isClickbaitOrSlopTitle(title: string): boolean {
  if (SLOP_PHRASE_PATTERN.test(title)) return true;

  const alphaChars = title.replace(/[^a-zA-Z]/g, "");
  if (alphaChars.length >= 14) {
    const upperChars = alphaChars.replace(/[^A-Z]/g, "");
    if (upperChars.length / alphaChars.length >= 0.72) {
      return true;
    }
  }

  const bangOrQuestionSpam = (title.match(/[!?]{3,}/g) ?? []).length;
  if (bangOrQuestionSpam >= 1) return true;

  const emojiMatches = title.match(/\p{Extended_Pictographic}/gu) ?? [];
  if (emojiMatches.length >= 5) return true;

  return false;
}

export function isRegionBlocked(video: VideoItem, countryCode: string): boolean {
  const code = countryCode.toUpperCase();
  if (video.allowedRegions && video.allowedRegions.length > 0) {
    return !video.allowedRegions.includes(code);
  }
  if (video.blockedRegions && video.blockedRegions.length > 0) {
    return video.blockedRegions.includes(code);
  }
  return false;
}

export function filterVideos(
  videos: VideoItem[],
  settings: UnslopSettings,
  countryCode: string,
  blockedChannelIds: Set<string>,
  options?: { bypassSlopFilters?: boolean }
): VideoItem[] {
  return videos.filter((video) => {
    if (blockedChannelIds.has(video.channelId)) return false;

    if (settings.longFormOnly) {
      if (video.liveBroadcastContent !== "live" && (video.durationSeconds ?? 0) < 1200) {
        return false;
      }
    }

    if (!options?.bypassSlopFilters) {
      if (settings.hideShorts && isLikelyShort(video)) return false;
      if (settings.hideClickbait && isClickbaitOrSlopTitle(video.title)) return false;
      if (settings.hideRegionBlocked && isRegionBlocked(video, countryCode)) return false;
    }

    return true;
  });
}
