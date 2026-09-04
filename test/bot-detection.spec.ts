import { describe, expect, it } from 'vitest';
import { detectBot } from '../src/bot-detection';

const BROWSER_UA =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function req(init: { ua?: string; cf?: Record<string, unknown> } = {}): Request {
	const headers: Record<string, string> = {};
	if (init.ua !== undefined) headers['user-agent'] = init.ua;
	return new Request('https://site.example/', { headers, cf: init.cf });
}

describe('detectBot', () => {
	it('classifies a real browser UA as human', () => {
		expect(detectBot(req({ ua: BROWSER_UA }))).toEqual({ bot: false, verified: false, category: '' });
	});

	it('classifies known bot UAs as unverified bots', () => {
		for (const ua of [
			'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
			'GPTBot/1.0',
			'curl/8.4.0',
			'python-requests/2.31.0',
		]) {
			expect(detectBot(req({ ua })), ua).toEqual({ bot: true, verified: false, category: '' });
		}
	});

	it('classifies a missing or empty UA as a bot', () => {
		expect(detectBot(req()).bot).toBe(true);
		expect(detectBot(req({ ua: '' })).bot).toBe(true);
	});

	it('trusts cf.verifiedBotCategory over the UA', () => {
		const detection = detectBot(req({ ua: BROWSER_UA, cf: { verifiedBotCategory: 'Search Engine Crawler' } }));
		expect(detection).toEqual({ bot: true, verified: true, category: 'Search Engine Crawler' });
	});

	it('trusts cf.botManagement.verifiedBot without a category', () => {
		const detection = detectBot(req({ ua: BROWSER_UA, cf: { botManagement: { verifiedBot: true } } }));
		expect(detection).toEqual({ bot: true, verified: true, category: '' });
	});

	it('treats a bot-range score as a bot, a human-range score falls through to the UA', () => {
		expect(detectBot(req({ ua: BROWSER_UA, cf: { botManagement: { score: 5 } } })).bot).toBe(true);
		expect(detectBot(req({ ua: BROWSER_UA, cf: { botManagement: { score: 80 } } })).bot).toBe(false);
		// Score 80 doesn't override a bot UA — either signal is enough.
		expect(detectBot(req({ ua: 'curl/8.4.0', cf: { botManagement: { score: 80 } } })).bot).toBe(true);
	});

	it('ignores score 0 (plan without bot management)', () => {
		expect(detectBot(req({ ua: BROWSER_UA, cf: { botManagement: { score: 0 } } })).bot).toBe(false);
	});
});
