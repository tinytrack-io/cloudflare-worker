# tinytrack-vercel

[TinyTrack](https://tinytrack.io) analytics for Vercel deployments. The Vercel counterpart of
[tinytrack-cloudflare-worker](https://github.com/tinytrack-io/tinytrack-cloudflare-worker).

This package has the following objectives:
- counts every page view server-side, from Edge Middleware
- serves the tracker and beacons first-party - (`/_tinytrack/*`)
- gets the TinyTrack script onto the page - used for clicks, scroll depth, goals, SPA navigations, and session time

## Two modes

| | Middleware mode | Proxy mode |
|---|---|---|
| Your site is | hosted on Vercel | on an external origin, with Vercel in front |
| Server-side pageviews | yes | yes |
| First-party `/_tinytrack/*` | yes | yes |
| Script tag | you render it (`scriptTagProps`) | injected into the HTML response |

Middleware runs *before* the response exists and cannot rewrite a body — that is the one thing the
Cloudflare worker does that Vercel middleware cannot. So a Vercel-hosted app renders the tag itself
(one line in your layout), while proxy mode, where the response really does pass through this code,
injects it the same way the worker does.

## Install

### Prerequisites
- A Vercel project
- Node.js 18+
- TinyTrack website ID

```sh
npm install @tinytrack/vercel
```

### 1. Add the environment variable

**Project → Settings → Environment Variables**, or:

```sh
vercel env add TINYTRACK_WEBSITE_ID
```

Add it to Production and Preview. Leaving it out of Development keeps `next dev` traffic out of your
stats.

### 2a. Middleware mode

`middleware.ts` at the project root (next to `app/`, or in `src/`):

```ts
import { createTinyTrackMiddleware } from '@tinytrack/vercel';

export const middleware = createTinyTrackMiddleware();

export const config = {
	// Everything except Next's build output. Do not exclude paths with file
	// extensions: the middleware serves /_tinytrack/tracker.js itself.
	matcher: ['/((?!_next/static|_next/image).*)'],
};
```

Then render the tag once, in your root layout:

```tsx
// app/layout.tsx
import { headers } from 'next/headers';
import { readEnv, resolveConfig, scriptTagProps } from '@tinytrack/vercel';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
	const cfg = resolveConfig(readEnv(), (await headers()).get('host') ?? undefined);
	return (
		<html lang="en">
			<head>
				<script {...scriptTagProps(cfg)} />
			</head>
			<body>{children}</body>
		</html>
	);
}
```

<details>
<summary>Pages Router</summary>

```tsx
// pages/_document.tsx
import Document, { Head, Html, Main, NextScript } from 'next/document';
import { readEnv, resolveConfig, scriptTagProps } from '@tinytrack/vercel';

export default class MyDocument extends Document {
	render() {
		const cfg = resolveConfig(readEnv());
		return (
			<Html>
				<Head>
					<script {...scriptTagProps(cfg)} />
				</Head>
				<body>
					<Main />
					<NextScript />
				</body>
			</Html>
		);
	}
}
```

`_document` has no request host, so set `TINYTRACK_DOMAIN` (or `NEXT_PUBLIC_TINYTRACK_DOMAIN`).
</details>

<details>
<summary>Any other framework</summary>

`buildScriptTag(cfg)` returns the same tag as an HTML string, for template engines and
non-React frameworks.
</details>

### 2b. Proxy mode

For a Vercel project that sits in front of an external origin. There is no app here — the
middleware *is* the deployment, exactly like a Cloudflare Worker Route:

```ts
// middleware.ts
import { createTinyTrackProxy } from '@tinytrack/vercel';

export const middleware = createTinyTrackProxy();

export const config = { matcher: ['/:path*'] };
```

Set `TINYTRACK_ORIGIN=https://origin.example` alongside `TINYTRACK_WEBSITE_ID`, and point your
domain's DNS at Vercel.

> Never point `TINYTRACK_ORIGIN` at the deployment that runs the proxy: it would fetch itself in a loop.

### 3. Deploy

```sh
vercel deploy --prod
```

## Configuration

| Var | Default | Notes |
|---|---|---|
| `TINYTRACK_WEBSITE_ID` | (none) | **Required.** Public by design. |
| `TINYTRACK_DOMAIN` | request hostname minus `www.` | **Set explicitly when one deployment serves multiple subdomains**, or sessions split. |
| `INJECT_SCRIPT` | `"true"` | Proxy mode only. `"false"` = server-side pageviews only. |
| `TINYTRACK_PATH_PREFIX` | `/_tinytrack` | First-party paths this package serves itself. |
| `TINYTRACK_ORIGIN` | (none) | **Proxy mode only.** The origin requests are forwarded to. |

Each is also read from a `NEXT_PUBLIC_`-prefixed name, so one value can serve both the middleware
and the tag your app renders.

## What gets tracked

- **Server-side:** one `page_view` per HTML document request. Static assets, `/api/`-style paths,
  Vercel internals (`/_vercel/*`), RSC and `__NEXT_DATA__` navigations, prefetches, and non-GET
  requests are skipped.
- **Client-side:** SPA navigations, outbound clicks, goals, scroll depth, session pings, custom
  events. The tag carries `data-skip-initial`, so the client never re-counts the pageview the server
  already sent.
- Bots are recorded for crawler/AI analytics.

Geo comes from Vercel's `x-vercel-ip-*` headers and the visitor's IP from `x-real-ip`, both
forwarded to `/api/track` in the request body and the `X-TinyTrack-IP` header so server-side and
client-side events resolve to the same visitor.

## Differences from the Cloudflare worker

| | Cloudflare worker | This package |
|---|---|---|
| Script injection | `HTMLRewriter`, always | streaming rewriter, proxy mode only |
| Geo / IP | `request.cf` | `x-vercel-ip-*`, `x-real-ip` |
| Response-type check | skips non-HTML responses | middleware mode cannot see the response, so it relies on the request filter alone |
| tracker.js cache | Cache API, per colo | per-isolate memo + `cache-control` |

Middleware mode counting a document request it never sees the response for means a document request
that ends in a non-HTML response can be counted. In practice the request filter (`sec-fetch-dest`,
extensions, path prefixes) covers this; proxy mode keeps the worker's exact behavior.

## Troubleshooting

- `vercel logs <deployment>` shows live logs; pageview failures log as `[TinyTrack] pageview tracking failed`.
- No data? Check the middleware `matcher` covers the page and `TINYTRACK_WEBSITE_ID` is set for that environment.
- Client events missing? Check the browser console for `/_tinytrack/tracker.js` (usually CSP or a leftover manual snippet).
- Double-counted pageviews? Your page renders the tag with `data-skip-initial="false"` while the middleware is also installed. Leave the default.
- Pageviews with no country? `x-vercel-ip-*` headers only exist on real deployments, never locally.

## Local development

```sh
vercel dev     # or: next dev
```

`curl -H 'Sec-Fetch-Dest: document' http://localhost:3000/` should return your HTML with the tag.
Tests: `npm test`. Typecheck: `npm run typecheck`.

Geo headers are absent locally, so local events carry no country/city.

## Uninstall

Delete `middleware.ts` (and the `<script>` tag) and redeploy; the site instantly serves without the
proxy. In proxy mode, point DNS back at your origin. Roll back a bad deploy from
**Project → Deployments → ⋯ → Instant Rollback**.
