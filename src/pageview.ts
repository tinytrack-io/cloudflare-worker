import { BotDetection } from './bot-detection';
import { API_URL, Config } from './config';
import { debugLog } from './debug';
import { CfGeo } from './types';

/**
 * Server-side page_view for a document request. Fired from ctx.waitUntil for
 * ANY response status — parity with snippet installs, where the script runs on
 * 404/500 pages too. The visitor's UA goes in the User-Agent header and the
 * real IP in X-TinyTrack-IP so /api/track derives the same visitor_id as
 * client-side beacons.
 */
export async function trackPageview(request: Request, cfg: Config, bot?: BotDetection): Promise<void> {
	const cf = request.cf as CfGeo | undefined;

	const event: Record<string, unknown> = {
		domain: cfg.domain,
		websiteId: cfg.websiteId,
		event: 'page_view',
		name: 'page_view',
		url: request.url,
		referrer: request.headers.get('referer') || '',
		languages: (request.headers.get('accept-language') || '').split(',')[0].trim() || '',
		// Geo travels in the body: the ingest endpoint's own cf reflects this
		// worker's subrequest, not the visitor.
		country_iso: cf?.country ?? '',
		region: cf?.region ?? '',
		city_name: cf?.city ?? '',
	};
	if (cf?.latitude !== undefined) event.latitude = cf.latitude;
	if (cf?.longitude !== undefined) event.longitude = cf.longitude;
	if (bot !== undefined) {
		// Edge classification travels with the event: the ingest endpoint can't
		// see cf.verifiedBotCategory for the visitor's request.
		event.bot = bot.bot;
		if (bot.verified) event.bot_verified = true;
		if (bot.category) event.bot_category = bot.category;
	}

	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		'User-Agent': request.headers.get('user-agent') || '',
	};
	const ip = request.headers.get('cf-connecting-ip');
	if (ip) headers['X-TinyTrack-IP'] = ip;

	debugLog(cfg.debug, 'sending pageview', { apiUrl: API_URL, event, headers });

	const response = await fetch(API_URL, {
		method: 'POST',
		headers,
		body: JSON.stringify({ events: [event] }),
		signal: AbortSignal.timeout(5000),
	});
	if (response.ok) {
		debugLog(cfg.debug, 'pageview succeeded', { status: response.status });
	} else {
		debugLog(cfg.debug, 'pageview failed', {
			status: response.status,
			body: await response.text().catch(() => '<unreadable>'),
		});
	}
}
