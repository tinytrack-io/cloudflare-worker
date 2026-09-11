import { API_URL, type Config } from './config';
import { debugLog } from './debug';

/**
 * Observe an HTML request for central crawler/AI classification. The caller
 * schedules delivery with ctx.waitUntil(). Browser activity is sent by tracker.js.
 * Forward the original UA and IP in headers; server observations carry no geo.
 */
export async function trackServerRequest(request: Request, cfg: Config): Promise<void> {
	const event = {
		domain: cfg.domain,
		websiteId: cfg.websiteId,
		event: 'server_request',
		name: 'server_request',
		url: request.url,
		referrer: request.headers.get('referer') || '',
		languages: (request.headers.get('accept-language') || '').split(',')[0].trim(),
	};
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		'User-Agent': request.headers.get('user-agent') || '',
		'X-TinyTrack-Proxy': 'cloudflare',
	};
	const ip = request.headers.get('cf-connecting-ip');
	if (ip) headers['X-TinyTrack-IP'] = ip;

	debugLog(cfg.debug, 'sending server_request');
	const response = await fetch(API_URL, {
		method: 'POST',
		headers,
		body: JSON.stringify({ events: [event] }),
		// Workers supports manual redirects; reject the resulting non-2xx below.
		redirect: 'manual',
		signal: AbortSignal.timeout(5000),
	});
	await response.body?.cancel();
	if (!response.ok) throw new Error('TinyTrack ingestion returned HTTP ' + response.status);
	debugLog(cfg.debug, 'server_request succeeded', { status: response.status });
}
