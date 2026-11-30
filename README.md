# MyTube

A clean, distraction-free, **Unslop-inspired** YouTube web client built with Next.js, TypeScript, and Tailwind CSS. Browse and watch public YouTube content for free using the official **YouTube Data API v3** and **YouTube IFrame Player**.

## Features

- **Country / Region Filtering:** Switch between countries (`IN`, `US`, `JP`, `GB`, `KR`, `DE`, `FR`, `CA`, `AU`, `BR`, `SG`, `AE`) using YouTube's native `regionCode`.
- **India-Only State Sub-Region Filter:** When **India (`IN`)** is selected, a secondary state dropdown unlocks (*Maharashtra*, *Tamil Nadu*, *Karnataka*, *Kerala*, *Telangana*, *Andhra Pradesh*, *West Bengal*, *Gujarat*, *Punjab*, *Rajasthan*, *Uttar Pradesh*, *Bihar*, *Delhi NCR*, *Odisha*, *Assam*) combining `regionCode=IN`, `relevanceLanguage`, and regional keywords/curated feeds. Selecting any other country hides the state filter completely.
- **Unslop & Focus Controls:**
  - **Hide Shorts:** Filter out short-form (`<= 65s`) and `#shorts` videos.
  - **Anti-Clickbait / Slop Filter:** Hide excessive ALL-CAPS / emoji-spam titles and channels on your local blocklist.
  - **Focus Watch Mode:** Hide recommendation sidebars while watching so you stay focused.
  - **Hide Region-Blocked:** Automatically filter or badge videos restricted in your selected country.
- **Channel & Playlist Explorer:** View channel headers, uploads, and playlists, plus **Follow Channels** locally without signing in.
- **Browser-Local Library:** **Watch Later**, **Followed Channels**, **Watch History**, and **Blocked Channels** persisted in `localStorage`.
- **Quota-Friendly Caching & BYOK Support:** Server-side TTL caching reduces YouTube API quota usage for shared traffic, with an optional browser-stored API key setting (`x-yt-api-key`) if needed.

## Getting Started

### 1. Get a YouTube Data API v3 Key
1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project and enable **YouTube Data API v3**.
3. Create an **API Key** under **APIs & Services -> Credentials**.

### 2. Configure Environment
```bash
cp .env.example .env.local
```
Set your API key in `.env.local`:
```env
YOUTUBE_API_KEY=your_youtube_data_api_v3_key
```

### 3. Install & Run
```bash
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

> **Note on Ads & Playback:** All playback uses the official `youtube-nocookie.com` / YouTube IFrame Player. Visitors signed into YouTube Premium in their browser watch ad-free automatically; non-Premium viewers see YouTube's standard ads. Videos where creators disabled embedding include a direct **Open on YouTube** link.

## Tech Stack

- **Framework:** Next.js 15 (App Router) + React 19 + TypeScript
- **Styling:** Tailwind CSS (editorial dark-room aesthetic)
- **Icons:** `lucide-react`
- **API:** YouTube Data API v3 (`videos.list`, `search.list`, `channels.list`, `playlists.list`, `playlistItems.list`)
