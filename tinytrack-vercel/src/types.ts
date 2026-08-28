export interface Env {
	/** TinyTrack website id (Settings → Tracking). Required for tracking; without it the middleware is inert. */
	TINYTRACK_WEBSITE_ID?: string;
	/** Site domain reported to TinyTrack. Default: request hostname minus a leading "www.". */
	TINYTRACK_DOMAIN?: string;
	/** "false" disables script injection in proxy mode (server-side pageviews only). Default: "true". */
	INJECT_SCRIPT?: string;
	/** First-party path prefix this package serves itself. Default: "/_tinytrack". */
	TINYTRACK_PATH_PREFIX?: string;
	/** Proxy mode only: absolute origin (e.g. "https://origin.example") requests are forwarded to. */
	TINYTRACK_ORIGIN?: string;
}

/**
 * Visitor geo, read from Vercel's `x-vercel-ip-*` request headers. The
 * Cloudflare worker reads the same fields off `request.cf`; on Vercel they
 * only exist as headers, and only on deployments (never `next dev`).
 */
export interface GeoInfo {
	country?: string;
	region?: string;
	city?: string;
	latitude?: string;
	longitude?: string;
}

/**
 * The slice of the platform context this package uses. Next.js middleware
 * passes a `NextFetchEvent`, Vercel Edge Functions a `RequestContext`; both
 * satisfy this.
 */
export interface RuntimeContext {
	waitUntil?(promise: Promise<unknown>): void;
}
