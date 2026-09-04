import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { API_URL, SITE, TEST_CF, mockFetch, okTrack, testEnv, trackCalls, trackedEvents } from './helpers';

const HTML = '<html><head><title>t</title></head><body><p>hi</p></body></html>';

const BROWSER_UA =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const BOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

afterEach(() => vi.unstubAllGlobals());

function documentRequest(userAgent: string, cf: Record<string, unknown> = TEST_CF): Request {
	return new Request(`${SITE}/`, {
		headers: { 'sec-fetch-dest': 'document', 'user-agent': userAgent, 'cf-connecting-ip': '203.0.113.10' },
		cf,
	});
}

async function run(request: Request, env = testEnv) {
	const ctx = createExecutionContext();
	const response = await worker.fetch(request, env, ctx);
	return { response, ctx };
}

describe('bot filtering', () => {
	it('labels a bot pageview by default', async () => {
		const { calls } = mockFetch({ [`${SITE}/`]: () => new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } }), [API_URL]: okTrack });

		const { ctx } = await run(documentRequest(BOT_UA));
		await waitOnExecutionContext(ctx);

		const [event] = await trackedEvents(calls);
		expect(event.bot).toBe(true);
	});

	it('labels a human pageview bot:false and forwards Cloudflare verified-bot data', async () => {
		const { calls } = mockFetch({ [`${SITE}/`]: () => new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } }), [API_URL]: okTrack });

		const human = await run(documentRequest(BROWSER_UA));
		await waitOnExecutionContext(human.ctx);
		const verified = await run(documentRequest(BROWSER_UA, { ...TEST_CF, verifiedBotCategory: 'AI Crawler' }));
		await waitOnExecutionContext(verified.ctx);

		const events = await trackedEvents(calls);
		expect(events[0]).toMatchObject({ bot: false });
		expect('bot_category' in events[0]).toBe(false);
		expect(events[1]).toMatchObject({ bot: true, bot_verified: true, bot_category: 'AI Crawler' });
	});

	it('with TINYTRACK_TRACK_BOTS=false, skips tracking and injection for bots but not humans', async () => {
		const { calls } = mockFetch({ [`${SITE}/`]: () => new Response(HTML, { headers: { 'content-type': 'text/html; charset=utf-8' } }), [API_URL]: okTrack });
		const env = { ...testEnv, TINYTRACK_TRACK_BOTS: 'false' };

		const bot = await run(documentRequest(BOT_UA), env);
		const botBody = await bot.response.text();
		await waitOnExecutionContext(bot.ctx);
		expect(botBody).not.toContain('data-skip-initial');
		expect(trackCalls(calls).length).toBe(0);

		const human = await run(documentRequest(BROWSER_UA), env);
		const humanBody = await human.response.text();
		await waitOnExecutionContext(human.ctx);
		expect(humanBody).toContain('data-skip-initial');
		expect(trackCalls(calls).length).toBe(1);
	});
});
