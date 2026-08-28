import { Config } from './config';
import { CfGeo } from './types';

/**
 * First-party beacon proxy: tracker.js posts here same-origin (adblock
 * resistant, no CORS preflight) and the worker forwards to /api/track with the
 * visitor's real IP and geo. Geo must ride in the body because the ingest
 * endpoint's own cf describes this worker's subrequest, not the visitor.
 */
export async function forwardBeacon(request: Request, cfg: Config): Promise<Response> {
	const bodyText = await request.text();
	const cf = request.cf as CfGeo | undefined;

	let outBody = bodyText;
	try {
		const parsed = JSON.parse(bodyText) as { events?: unknown[] } | Record<string, unknown>;
		const events = Array.isArray((parsed as { events?: unknown[] }).events)
			? ((parsed as { events: unknown[] }).events)
			: [parsed];
		for (const item of events) {
			if (!item || typeof item !== 'object') continue;
			const event = item as Record<string, unknown>;
			if (!event.country_iso && cf?.country) event.country_iso = cf.country;
			if (!event.region && cf?.region) event.region = cf.region;
			if (!event.city_name && cf?.city) event.city_name = cf.city;
			if (event.latitude === undefined && cf?.latitude !== undefined) event.latitude = cf.latitude;
			if (event.longitude === undefined && cf?.longitude !== undefined) event.longitude = cf.longitude;
		}
		outBody = JSON.stringify({ events });
	} catch {
		// Malformed JSON: forward verbatim and let the API reject it.
	}

	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		'User-Agent': request.headers.get('user-agent') || '',
	};
	const ip = request.headers.get('cf-connecting-ip');
	if (ip) headers['X-TinyTrack-IP'] = ip;

	try {
		const upstream = await fetch(cfg.apiUrl, {
			method: 'POST',
			headers,
			body: outBody,
			signal: AbortSignal.timeout(10000),
		});
		return new Response(upstream.body, {
			status: upstream.status,
			headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
		});
	} catch {
		return new Response(JSON.stringify({ error: 'upstream unavailable' }), {
			status: 502,
			headers: { 'content-type': 'application/json' },
		});
	}
}
