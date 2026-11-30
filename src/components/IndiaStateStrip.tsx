"use client";

import { MapPin } from "lucide-react";
import { useLibraryState } from "@/hooks/useLibraryState";
import { INDIA_STATES, isIndiaRegion } from "@/lib/regions";
import { saveRegionPreference } from "@/lib/storage";

export function IndiaStateStrip() {
  const { region } = useLibraryState();

  if (!isIndiaRegion(region.country)) {
    return null;
  }

  return (
    <div className="border-b border-border bg-surface/80">
      <div className="mx-auto flex max-w-[1600px] items-center gap-2.5 overflow-x-auto px-4 py-2.5 no-scrollbar sm:px-6">
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent">
          <MapPin className="h-3.5 w-3.5" />
          <span>India States</span>
        </span>

        <div className="flex items-center gap-1.5">
          {INDIA_STATES.map((st) => {
            const active = region.indiaState === st.code;
            return (
              <button
                key={st.code}
                type="button"
                onClick={() =>
                  saveRegionPreference({
                    country: "IN",
                    indiaState: st.code
                  })
                }
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "border-accent bg-accent text-white"
                    : "border-border bg-canvas text-muted hover:border-ink/30 hover:text-ink"
                }`}
              >
                {st.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
