# MyTube

A YouTube-style, distraction-controllable web client built with Next.js, TypeScript, Tailwind CSS, the **YouTube Data API v3**, and **Gemini AI** (`@google/genai`).

## Features

- **YouTube-Exact UI:** Familiar YouTube dark interface (`#0F0F0F`), collapsible guide sidebar (`240px` / `72px`), sticky filter chips, creator avatars, and classic 2-column Watch page.
- **Infinite Scroll Feeds:** Automatically loads more videos as you scroll across **For You**, **Subscriptions**, **Trending**, **World Trending**, and **Search**.
- **Country & India-Only State Filtering:** Switch countries (`IN`, `US`, `JP`, `GB`, `KR`, `DE`, `FR`, `CA`, `AU`, `BR`, `SG`, `AE`). Selecting **India (`IN`)** unlocks a 1-click **State Strip** (*All India, Maharashtra, Tamil Nadu, Karnataka, Kerala, Telangana, AP, West Bengal, Gujarat, Punjab, Rajasthan, UP, Bihar, Delhi NCR, Odisha, Assam*) with a 14-day recency window for state trending.
- **World Trending:** Dedicated global feed blending `mostPopular` charts across `US`, `IN`, `GB`, `JP`, `KR`, and `BR` with country badges.
- **Exact Trending + Unslop Controls:** View exact 1:1 `chart=mostPopular` trending ranks (`#1`, `#2`, `#3`...) by default, or toggle **Unslop** filters (*Hide Shorts*, *Hide Clickbait*, *Long-Form 20m+*, *Hide Country-Blocked*, *Focus Mode*, *Pause History*).
- **Per-User "For You" Personalization (No Login):** Browser-local watch history, search history, followed channels, and interest chips tailor each visitor's feed separately.
- **Live Search Recommendations:** Zero-quota autocomplete suggestions, recent searches, followed channel matches, plus **Ask AI to Find** natural-language discovery.
- **Gemini AI Video Copilot (`/watch/[id]`):** 1-click summary, clickable jump-to timestamps, **"Worth Watching?"** 3-bullet clickbait/fluff verdict, and Q&A powered directly by Gemini YouTube URL understanding.

## Environment Variables

Set these on Railway (Service → **Variables**) or in `.env.local` locally:

```env
YOUTUBE_API_KEY=your_youtube_data_api_v3_key
Gemini_Api_key=your_gemini_api_key
```

*(Both `Gemini_Api_key` and `GEMINI_API_KEY` are supported.)*

## Local Setup

```bash
npm install
npm run dev
```
