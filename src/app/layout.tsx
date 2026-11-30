import type { Metadata } from "next";
import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";
import "./globals.css";

export const metadata: Metadata = {
  title: "MyTube — Clean Global & India-State YouTube Client",
  description:
    "Watch public YouTube content free of algorithmic clutter, with country-level filtering and India-only state discovery."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-canvas text-ink antialiased">
        <Suspense fallback={<div className="h-16 border-b border-border bg-surface" />}>
          <Navbar />
        </Suspense>
        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
