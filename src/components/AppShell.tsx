"use client";

import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";
import { PwaManager } from "@/components/PwaManager";
import { SidebarRail } from "@/components/SidebarRail";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-canvas text-ink">
      <PwaManager />

      <Suspense fallback={<div className="h-14 border-b border-border bg-canvas" />}>
        <Navbar />
      </Suspense>

      <div className="mx-auto flex w-full max-w-[1800px]">
        <Suspense fallback={<div className="hidden w-[232px] border-r border-border bg-canvas md:block" />}>
          <SidebarRail />
        </Suspense>

        <main className="min-w-0 flex-1 px-4 py-4 pb-[calc(4.75rem+env(safe-area-inset-bottom))] sm:px-6 md:pb-8">
          {children}
        </main>
      </div>
    </div>
  );
}
