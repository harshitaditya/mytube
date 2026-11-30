"use client";

import { useLibraryState } from "@/hooks/useLibraryState";
import { INDIA_STATES, isIndiaRegion } from "@/lib/regions";
import { saveRegionPreference } from "@/lib/storage";

export function IndiaStateStrip() {
  const { region } = useLibraryState();

  if (!isIndiaRegion(region.country)) {
    return null;
  }

  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar text-xs">
      <span className="shrink-0 font-semibold text-muted">India State:</span>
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
            className={`shrink-0 rounded-full border px-3 py-1 font-medium transition ${
              active
                ? "border-accent bg-accent text-white"
                : "border-border bg-surface text-ink hover:bg-elevated"
            }`}
          >
            {st.name}
          </button>
        );
      })}
    </div>
  );
}
