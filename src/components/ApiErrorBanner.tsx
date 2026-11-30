"use client";

import { AlertTriangle } from "lucide-react";

interface ApiErrorBannerProps {
  message: string;
  onRetry: () => void;
}

export function ApiErrorBanner({ message, onRetry }: ApiErrorBannerProps) {
  return (
    <div className="rounded-xl border border-border bg-surface p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div className="flex-1 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">Unable to load YouTube data</h2>
            <p className="mt-1 text-sm text-muted">{message}</p>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg bg-elevated px-3.5 py-1.5 text-xs font-medium text-ink transition hover:bg-[#383838]"
          >
            Retry
          </button>
        </div>
      </div>
    </div>
  );
}
