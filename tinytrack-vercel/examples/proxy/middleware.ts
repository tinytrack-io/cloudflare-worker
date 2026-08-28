import { createTinyTrackProxy } from '@tinytrack/vercel';

/**
 * A Vercel project that is nothing but a proxy: every request is forwarded to
 * TINYTRACK_ORIGIN, counted, and returned with the tracker tag injected. This
 * is the direct analogue of a Cloudflare Worker Route.
 */
export const middleware = createTinyTrackProxy();

export const config = { matcher: ['/:path*'] };
