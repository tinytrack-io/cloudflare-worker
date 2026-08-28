# Examples

Drop-in files, not runnable projects — copy them into a Vercel project that has
`@tinytrack/vercel` installed.

- **`nextjs-app-router/`** — middleware mode: `middleware.ts` counts pageviews and serves the
  first-party endpoints, `app/layout.tsx` renders the tracker tag.
- **`proxy/`** — proxy mode: a Vercel deployment that fronts an external origin, counts pageviews
  *and* injects the tag into the HTML response.
