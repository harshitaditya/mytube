"use client";

import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";

interface InfiniteScrollTriggerProps {
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}

export function InfiniteScrollTrigger({
  hasMore,
  loadingMore,
  onLoadMore
}: InfiniteScrollTriggerProps) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onLoadMore();
        }
      },
      { rootMargin: "420px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, onLoadMore]);

  if (!hasMore) return null;

  return (
    <div ref={sentinelRef} className="flex justify-center py-6">
      <button
        type="button"
        disabled={loadingMore}
        onClick={onLoadMore}
        className="inline-flex items-center gap-2 rounded-full bg-elevated px-5 py-2 text-xs font-medium text-ink transition hover:bg-[#383838] disabled:opacity-60"
      >
        {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        <span>{loadingMore ? "Loading more videos..." : "Load More"}</span>
      </button>
    </div>
  );
}
