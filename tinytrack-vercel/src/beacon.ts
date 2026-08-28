import { Config } from './config';
import { readClientIp, readGeo } from './geo';

/**
 * First-party beacon proxy: tracker.js posts here same-origin (adblock
 * resistant, no CORS preflight) and this forwards to /api/track with the
 * visitor's real IP and geo. Geo must ride in the body because the ingest
 * endpoint sees this function's subrequest, not the visitor.
 */
export async function forwardBeacon(request: Request, cfg: Config): Promise<Response> {
	const bodyText = await request.text();
	const geo = readGeo(request);

	let outBody = bodyText;
	try {
		const parsed = JSON.parse(bodyText) as { events?: unknown[] } | Record<string, unknown>;
		const events = Array.isArray((parsed as { events?: unknown[] }).events)
			? (parsed as { events: unknown[] }).events
			: [parsed];
		for (const item of events) {
			if (!item || typeof item !== 'object') continue;
			const event = item as Record<string, unknown>;
			if (!event.country_iso && geo.country) event.country_iso = geo.country;
			if (!event.region && geo.region) event.region = geo.region;
			if (!event.city_name && geo.city) event.city_name = geo.city;
			if (event.latitude === undefined && geo.latitude !== undefined) event.latitude = geo.latitude;
			if (event.longitude === undefined && geo.longitude !== undefined) event.longitude = geo.longitude;
		}
		outBody = JSON.stringify({ events });
	} catch {
		// Malformed JSON: forward verbatim and let the API reject it.
	}

	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		'User-Agent': request.headers.get('user-agent') || '',
	};
	const ip = readClientIp(request);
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
