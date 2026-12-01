"use client";

import { useEffect, useRef } from "react";

interface YTPlayerInstance {
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  setPlaybackRate: (suggestedRate: number) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId: string;
      host?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED?: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable"));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      existingReady?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error("YT Player API did not initialize"));
      }
    };

    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error("Failed to load YouTube IFrame API"));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface YouTubePlayerProps {
  videoId: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  playbackRate: number;
  seekRequest: { seconds: number; nonce: number } | null;
  pauseTrigger: number;
  onEnded?: () => void;
}

export function YouTubePlayer({
  videoId,
  title,
  channelTitle,
  thumbnailUrl,
  playbackRate,
  seekRequest,
  pauseTrigger,
  onEnded
}: YouTubePlayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const playbackRateRef = useRef(playbackRate);
  const onEndedRef = useRef(onEnded);

  playbackRateRef.current = playbackRate;
  onEndedRef.current = onEnded;

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: channelTitle || "MyTube",
        album: "MyTube",
        artwork: thumbnailUrl ? [{ src: thumbnailUrl, sizes: "480x360", type: "image/jpeg" }] : []
      });
    } catch {
      // Ignore MediaSession metadata errors
    }
  }, [title, channelTitle, thumbnailUrl]);

  useEffect(() => {
    let cancelled = false;
    readyRef.current = false;
    playerRef.current = null;

    const mountContainer = hostRef.current;
    if (!mountContainer) return;

    mountContainer.innerHTML = "";
    const targetEl = document.createElement("div");
    targetEl.className = "h-full w-full";
    mountContainer.appendChild(targetEl);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled) return;
        const player = new YT.Player(targetEl, {
          videoId,
          host: "https://www.youtube-nocookie.com",
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: 1,
            rel: 0,
            playsinline: 1,
            modestbranding: 1
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              readyRef.current = true;
              try {
                player.setPlaybackRate(playbackRateRef.current);
              } catch {
                // Ignore unsupported rate error
              }
            },
            onStateChange: (event) => {
              const endedCode = YT.PlayerState?.ENDED ?? 0;
              if (event.data === endedCode) {
                onEndedRef.current?.();
              }
            }
          }
        });
        playerRef.current = player;
      })
      .catch(() => {
        if (cancelled || !mountContainer) return;
        const iframe = document.createElement("iframe");
        iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&playsinline=1`;
        iframe.title = title;
        iframe.className = "h-full w-full border-0";
        iframe.allow =
          "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
        iframe.allowFullscreen = true;
        mountContainer.innerHTML = "";
        mountContainer.appendChild(iframe);
      });

    return () => {
      cancelled = true;
      readyRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        // Ignore cleanup errors
      }
      playerRef.current = null;
    };
  }, [videoId, title]);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current) return;
    try {
      playerRef.current.setPlaybackRate(playbackRate);
    } catch {
      // Ignore rate errors
    }
  }, [playbackRate]);

  useEffect(() => {
    if (!seekRequest || !readyRef.current || !playerRef.current) return;
    try {
      playerRef.current.seekTo(seekRequest.seconds, true);
      playerRef.current.playVideo();
    } catch {
      // Ignore seek errors
    }
  }, [seekRequest]);

  useEffect(() => {
    if (pauseTrigger <= 0 || !readyRef.current || !playerRef.current) return;
    try {
      playerRef.current.pauseVideo();
    } catch {
      // Ignore pause errors
    }
  }, [pauseTrigger]);

  return <div ref={hostRef} className="h-full w-full" />;
}
