"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, KeyRound } from "lucide-react";
import { getCustomApiKey, saveCustomApiKey } from "@/lib/storage";

interface ApiErrorBannerProps {
  message: string;
  code?: string;
  onRetry: () => void;
}

export function ApiErrorBanner({ message, code, onRetry }: ApiErrorBannerProps) {
  const [apiKey, setApiKey] = useState("");
  const showKeyInput =
    code === "MISSING_API_KEY" || code === "QUOTA_EXCEEDED" || code === "INVALID_API_KEY";

  useEffect(() => {
    setApiKey(getCustomApiKey());
  }, []);

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    saveCustomApiKey(apiKey);
    onRetry();
  };

  return (
    <div className="rounded-lg border border-border bg-surface p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div className="flex-1 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">Unable to load YouTube data</h2>
            <p className="mt-1 text-sm text-muted">{message}</p>
          </div>

          {showKeyInput && (
            <form onSubmit={handleSaveKey} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <KeyRound className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Optional: paste your YouTube Data API v3 key (saved in browser)"
                  className="h-9 w-full rounded-md border border-border bg-canvas pl-9 pr-3 text-xs text-ink placeholder:text-muted focus:border-ink/50 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="h-9 rounded-md bg-accent px-4 text-xs font-medium text-white transition hover:opacity-90"
              >
                Save Key &amp; Retry
              </button>
            </form>
          )}

          {!showKeyInput && (
            <button
              type="button"
              onClick={onRetry}
              className="rounded-md border border-border bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-border"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
