import { Config } from './config';

const UNAVAILABLE_BODY = '// tracker temporarily unavailable';
const TTL_MS = 3600_000;
const CACHE_CONTROL = 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400';

interface Entry {
	body: string;
	expires: number;
}

/**
 * Vercel's edge runtime has no Cache API, and middleware responses bypass the
 * CDN, so tracker.js is memoized per isolate instead. The cache-control header
 * still earns a CDN hit when these handlers are mounted as a route/function
 * rather than in middleware, and a browser hit either way.
 */
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<Response>>();

/** Test helper: drop the per-isolate memo. */
export function resetTrackerCache(): void {
	cache.clear();
	inflight.clear();
}

export async function serveTrackerAsset(cfg: Config): Promise<Response> {
	const url = cfg.trackerUpstreamUrl;

	const hit = cache.get(url);
	if (hit && hit.expires > Date.now()) return script(hit.body);

	// Collapse a stampede: one upstream fetch per isolate, not one per request.
	const pending = inflight.get(url);
	if (pending) return pending.then((r) => r.clone());

	const request = fetchTracker(url).finally(() => inflight.delete(url));
	inflight.set(url, request);
	return request.then((r) => r.clone());
}

async function fetchTracker(url: string): Promise<Response> {
	let upstream: Response;
	try {
		upstream = await fetch(url, { signal: AbortSignal.timeout(10000) });
	} catch {
		return unavailable();
	}
	if (!upstream.ok) return unavailable();

	const body = await upstream.text();
	cache.set(url, { body, expires: Date.now() + TTL_MS });
	return script(body);
}

function script(body: string): Response {
	return new Response(body, {
		headers: {
			'content-type': 'application/javascript; charset=utf-8',
			'cache-control': CACHE_CONTROL,
		},
	});
}

function unavailable(): Response {
	return new Response(UNAVAILABLE_BODY, {
		status: 502,
		headers: {
			'content-type': 'application/javascript; charset=utf-8',
			'cache-control': 'no-store',
		},
	});
}
