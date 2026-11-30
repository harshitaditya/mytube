"use client";

import { Suspense } from "react";
import { IndiaStateStrip } from "@/components/IndiaStateStrip";
import { Navbar } from "@/components/Navbar";
import { SidebarRail } from "@/components/SidebarRail";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <Suspense fallback={<div className="h-14 border-b border-border bg-surface" />}>
        <Navbar />
        <IndiaStateStrip />
      </Suspense>

      <div className="mx-auto flex max-w-[1600px]">
        <Suspense fallback={<div className="hidden w-[208px] border-r border-border bg-surface/60 md:block" />}>
          <SidebarRail />
        </Suspense>

        <main className="min-w-0 flex-1 px-4 py-6 pb-20 sm:px-6 md:pb-8">{children}</main>
      </div>
    </div>
  );
}
