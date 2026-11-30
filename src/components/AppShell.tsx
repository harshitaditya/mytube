"use client";

import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";
import { SidebarRail } from "@/components/SidebarRail";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <Suspense fallback={<div className="h-14 border-b border-border bg-canvas" />}>
        <Navbar />
      </Suspense>

      <div className="mx-auto flex max-w-[1640px]">
        <Suspense fallback={<div className="hidden w-[232px] border-r border-border bg-canvas md:block" />}>
          <SidebarRail />
        </Suspense>

        <main className="min-w-0 flex-1 px-4 py-4 pb-20 sm:px-6 md:pb-8">{children}</main>
      </div>
    </div>
  );
}
