# instagramwrap

A 100% client-side, mobile-POV **Instagram Wrapped** web application built with TypeScript, Vite, JSZip, Chart.js, and html2canvas.

Drop your official Instagram JSON export `.zip` (including multi-part or nested `.zip` exports) or unzipped folder directly in the browser to generate a 12-poster vertical story experience for your latest year.

## Features

- **100% Client-Side & Private:** All ZIP extraction and JSON parsing happen locally in browser memory — nothing is ever uploaded to a server.
- **Path-Resilient & Encoding-Aware:** Handles both archive-root and `your_instagram_activity/` paths, multi-part/nested `.zip` archives, and Meta's UTF-8-encoded-as-Latin-1 strings.
- **12 Poster Slides:** Total Messages Sent (with YoY delta, shares, voice notes & reactions), Top 5 Chats (1-on-1 & Groups toggle), 24-Hour Chronotype (Chart.js), Busiest Day & Month (Chart.js + interactive CSS Year Heatmap), Longest DM Streak, Top Words & Emojis, Likes Given, Comments Written, Story Activity, Followers vs Following, Watch Time Proxy & Saved Posts, and a shareable Personality Poster.
- **Export & Share:** Save any poster or the final Personality Card as a high-resolution PNG via `html2canvas` (with native Web Share support on compatible devices).

## Getting Started

```bash
npm install
npm run dev
```

## Scripts

- `npm run dev` — Start the Vite development server
- `npm test` — Run Vitest unit tests
- `npm run build` — Typecheck (`tsc`) and build production bundle (`vite build`)
