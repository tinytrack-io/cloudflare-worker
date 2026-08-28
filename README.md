# tinytrack-cloudflare-worker

[TinyTrack](https://tinytrack.io) analytics worker for Cloudflare based deployments.

This worker has the following objectives:
- counts every page view server-side
- auto-injects the TinyTrack script - used for clicks, scroll depth, goals, SPA navigations, and session time
- serves the tracker and beacons first-party - (`/_tinytrack/*`)

Responses pass through tinytrack analytics.

## Install

### Prerequisites:
- Requires a Cloudflare account with your site's DNS proxied
- Node.js 18+
- TinyTrack website ID

### 1. Setup
```sh
git clone https://github.com/tinytrack-io/tinytrack-cloudflare-worker
cd tinytrack-cloudflare-worker
npm install
npx wrangler login
```

### 2. Add tinytrack websiteId secret
```sh
npx wrangler secret put TINYTRACK_WEBSITE_ID
```

### 3. Deploy
```sh
npm run deploy
```

## Cloudflare configuration

**Workers & Pages → tinytrack-cloudflare-worker → Domains → Add Route**, e.g. `example.com/*`, covering the whole site.

> Use Worker **Routes**, not Custom Domains: a Custom Domain replaces your origin and breaks the proxy.

## Configuration

| Var | Default | Notes |
|---|---|---|
| `TINYTRACK_WEBSITE_ID` | (none) | **Required.** Public by design. |
| `TINYTRACK_DOMAIN` | request hostname minus `www.` | **Set explicitly when your route spans multiple subdomains**, or sessions split. |
| `INJECT_SCRIPT` | `"true"` | `"false"` = server-side pageviews only. |
| `TINYTRACK_PATH_PREFIX` | `/_tinytrack` | First-party paths the worker serves itself. |


## What gets tracked

- **Server-side:** one `page_view` per HTML request (any status). Static assets, `/api/`-style paths, prefetches, and non-GET requests are skipped.
- **Client-side:** SPA navigations, outbound clicks, goals, scroll depth, session pings, custom events. The injected script skips the initial pageview, so there is no double counting.
- Bots are recorded for crawler/AI analytics

## Troubleshooting

- `npx wrangler tail` shows live logs; pageview failures log as `[TinyTrack] pageview tracking failed`.
- No data? Check the route covers the page and `TINYTRACK_WEBSITE_ID` is set.
- Client events missing? Check the browser console for `/_tinytrack/tracker.js` (usually CSP or a leftover manual snippet).

## Local development

```sh
npx wrangler dev --host your-real-site.com
```

`curl -H 'Sec-Fetch-Dest: document' http://localhost:8787/` should return your HTML with the injected tag. Tests: `npm test`. Typecheck: `npm run typecheck`.

## Uninstall

Remove the Worker Route and your site instantly serves direct from origin. Then `npx wrangler delete` when done. Roll back a bad deploy from **Workers & Pages → Deployments → Rollback**.
