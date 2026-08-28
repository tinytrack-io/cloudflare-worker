import { Config } from './config';
import { readClientIp, readGeo } from './geo';

/**
 * Server-side page_view for a document request. Fired through waitUntil so it
 * never delays the response. The visitor's UA goes in the User-Agent header
 * and the real IP in X-TinyTrack-IP so /api/track derives the same visitor_id
 * as client-side beacons.
 */
export async function trackPageview(request: Request, cfg: Config): Promise<void> {
	const geo = readGeo(request);

	const event: Record<string, unknown> = {
		domain: cfg.domain,
		websiteId: cfg.websiteId,
		event: 'page_view',
		name: 'page_view',
		url: request.url,
		referrer: request.headers.get('referer') || '',
		languages: (request.headers.get('accept-language') || '').split(',')[0].trim() || '',
		// Geo travels in the body: the ingest endpoint sees this function's
		// subrequest, not the visitor.
		country_iso: geo.country ?? '',
		region: geo.region ?? '',
		city_name: geo.city ?? '',
	};
	if (geo.latitude !== undefined) event.latitude = geo.latitude;
	if (geo.longitude !== undefined) event.longitude = geo.longitude;

	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		'User-Agent': request.headers.get('user-agent') || '',
	};
	const ip = readClientIp(request);
	if (ip) headers['X-TinyTrack-IP'] = ip;

	await fetch(cfg.apiUrl, {
		method: 'POST',
		headers,
		body: JSON.stringify({ events: [event] }),
		signal: AbortSignal.timeout(5000),
	});
}
