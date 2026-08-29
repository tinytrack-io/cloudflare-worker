import { TRACKER_UPSTREAM_URL } from './config';

const UNAVAILABLE_BODY = '// tracker temporarily unavailable';

/**
 * Serve tracker.js first-party, cached for an hour per colo via the Cache API.
 * The fresh Response gets explicit Cache-Control because cache.put refuses
 * non-cacheable responses; failures are never cached.
 * `upstreamUrl` is overridable for tests only (cache isolation).
 */
export async function serveTrackerAsset(ctx: ExecutionContext, upstreamUrl: string = TRACKER_UPSTREAM_URL): Promise<Response> {
	const cache = caches.default;
	const cacheKey = new Request(upstreamUrl);

	const hit = await cache.match(cacheKey);
	if (hit) return hit;

	let upstream: Response;
	try {
		upstream = await fetch(upstreamUrl, { signal: AbortSignal.timeout(10000) });
	} catch {
		return unavailable();
	}
	if (!upstream.ok) return unavailable();

	const response = new Response(upstream.body, {
		headers: {
			'content-type': 'application/javascript; charset=utf-8',
			'cache-control': 'public, max-age=3600',
		},
	});
	ctx.waitUntil(cache.put(cacheKey, response.clone()));
	return response;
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
