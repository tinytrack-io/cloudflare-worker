import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { API_URL, SITE, TEST_CF, mockFetch, okTrack, testEnv, trackCalls, trackedEvents } from './helpers';

const HTML = '<html><head><title>t</title></head><body><p>hi</p></body></html>';

afterEach(() => vi.unstubAllGlobals());

function htmlRoute(body = HTML, status = 200, headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8' }) {
	return () => new Response(body, { status, headers });
}

function documentRequest(path: string, init: RequestInit & { cf?: Record<string, unknown> } = {}): Request {
	return new Request(`${SITE}${path}`, {
		...init,
		headers: {
			'sec-fetch-dest': 'document',
			'user-agent': 'Mozilla/5.0 TestBrowser',
			'cf-connecting-ip': '203.0.113.10',
			...(init.headers as Record<string, string> | undefined),
		},
		cf: init.cf ?? TEST_CF,
	});
}

async function run(request: Request, env = testEnv) {
	const ctx = createExecutionContext();
	const response = await worker.fetch(request, env, ctx);
	return { response, ctx };
}

describe('TinyTrackWorker', () => {
	it('disables server observations independently of browser tracker injection', async () => {
		const { calls } = mockFetch({ [`${SITE}/`]: htmlRoute() });
		const { response, ctx } = await run(documentRequest('/'), { ...testEnv, TINYTRACK_SERVER_REQUESTS: 'false' });
		const body = await response.text();
		await waitOnExecutionContext(ctx);
		expect(body).toContain('src="/_tinytrack/tracker.js"');
		expect(body).not.toContain('data-skip-initial');
		expect(trackCalls(calls)).toHaveLength(0);
	});

	it.each(['Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36', 'Googlebot/2.1', 'GPTBot/1.0', 'UnknownCrawler/1.0'])(
		'observes %s for central classification even without Fetch Metadata or HTML Accept', async (ua) => {
			const { calls } = mockFetch({ [`${SITE}/article`]: htmlRoute(), [API_URL]: okTrack });
			const { response, ctx } = await run(new Request(`${SITE}/article`, { headers: { 'user-agent': ua, accept: 'application/json' } }));
			await response.text();
			await waitOnExecutionContext(ctx);
			expect(await trackedEvents(calls)).toEqual([expect.objectContaining({ event: 'server_request' })]);
			expect(trackCalls(calls)[0].headers.get('user-agent')).toBe(ua);
		}
	);

	it('delivers observations in the background without delaying the page response', async () => {
		let finish!: (response: Response) => void;
		mockFetch({ [`${SITE}/`]: htmlRoute(), [API_URL]: () => new Promise(resolve => { finish = resolve; }) });
		const { response, ctx } = await run(documentRequest('/'));
		expect(await response.text()).toContain('tracker.js');
		finish(new Response(null, { status: 204 }));
		await waitOnExecutionContext(ctx);
	});

	it.each<Record<string, string>>([{ rsc: '1' }, { 'next-router-prefetch': '1' }, { purpose: 'prerender' }])('passes framework/speculative requests through without observations or injection: %j', async headers => {
		const { calls } = mockFetch({ [`${SITE}/article`]: htmlRoute() });
		const { response, ctx } = await run(documentRequest('/article', { headers }));
		expect(await response.text()).toBe(HTML);
		await waitOnExecutionContext(ctx);
		expect(trackCalls(calls)).toHaveLength(0);
	});
	it('injects the browser tracker and sends one server observation for an HTML 200', async () => {
		const { calls } = mockFetch({ [`${SITE}/`]: htmlRoute(), [API_URL]: okTrack });

		const { response, ctx } = await run(documentRequest('/'));
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		expect(body).not.toContain('data-skip-initial');
		expect(body).toContain('src="/_tinytrack/tracker.js"');
		expect(trackCalls(calls).length).toBe(1);
		expect(await trackedEvents(calls)).toEqual([{
			domain: 'site.example', websiteId: 'wid_test', event: 'server_request', name: 'server_request',
			url: `${SITE}/`, referrer: '', languages: '',
		}]);
		expect(trackCalls(calls)[0].headers.get('x-tinytrack-ip')).toBe('203.0.113.10');
		expect(trackCalls(calls)[0].headers.get('user-agent')).toBe('Mozilla/5.0 TestBrowser');
	});

	it('observes an HTML 404 without injecting the script', async () => {
		const { calls } = mockFetch({
			[`${SITE}/missing`]: htmlRoute('<html><head></head><body>not found</body></html>', 404),
			[API_URL]: okTrack,
		});

		const { response, ctx } = await run(documentRequest('/missing'));
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(404);
		expect(body).not.toContain('tracker.js');
		expect(trackCalls(calls).length).toBe(1);
	});

	it('passes static assets through untouched, no tracking', async () => {
		const { calls } = mockFetch({
			[`${SITE}/app.css`]: () => new Response('body{color:red}', { headers: { 'content-type': 'text/css' } }),
		});

		const { response, ctx } = await run(documentRequest('/app.css', { headers: { 'sec-fetch-dest': 'style' } }));
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('body{color:red}');
		expect(trackCalls(calls).length).toBe(0);
	});

	it('passes redirects through untouched, no tracking', async () => {
		const { calls } = mockFetch({
			[`${SITE}/old`]: () => new Response(null, { status: 302, headers: { location: `${SITE}/new` } }),
		});

		const { response, ctx } = await run(
			new Request(`${SITE}/old`, { redirect: 'manual', headers: { 'sec-fetch-dest': 'document' } })
		);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(302);
		expect(response.headers.get('location')).toBe(`${SITE}/new`);
		expect(trackCalls(calls).length).toBe(0);
	});

	it('observes non-UTF-8 HTML pages without rewriting them', async () => {
		const { calls } = mockFetch({
			[`${SITE}/sjis`]: htmlRoute('<html><head></head><body>x</body></html>', 200, {
				'content-type': 'text/html; charset=shift_jis',
			}),
			[API_URL]: okTrack,
		});

		const { response, ctx } = await run(documentRequest('/sjis'));
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(body).not.toContain('tracker.js');
		expect(trackCalls(calls).length).toBe(1);
	});

	it('observes HTML without rewriting it when INJECT_SCRIPT=false', async () => {
		const { calls } = mockFetch({ [`${SITE}/`]: htmlRoute(), [API_URL]: okTrack });

		const { response, ctx } = await run(documentRequest('/'), { ...testEnv, INJECT_SCRIPT: 'false' });
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(body).toBe(HTML);
		expect(trackCalls(calls).length).toBe(1);
	});

	it('is a pure proxy when TINYTRACK_WEBSITE_ID is missing', async () => {
		const { calls } = mockFetch({ [`${SITE}/`]: htmlRoute() });

		const { response, ctx } = await run(documentRequest('/'), { ...testEnv, TINYTRACK_WEBSITE_ID: '' });
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		expect(body).toBe(HTML);
		expect(trackCalls(calls).length).toBe(0);
	});

	it('survives an unreachable ingest API without affecting the visitor', async () => {
		const { calls } = mockFetch({
			[`${SITE}/`]: htmlRoute(),
			[API_URL]: () => {
				throw new Error('down');
			},
		});

		const { response, ctx } = await run(documentRequest('/'));
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		expect(body).toContain('src="/_tinytrack/tracker.js"');
		expect(trackCalls(calls).length).toBe(1);
	});

	it.each(['page_view', 'external_link'])('forwards first-party %s beacons with enrichment', async (event) => {
		const { calls } = mockFetch({ [API_URL]: okTrack });

		const { response, ctx } = await run(
			new Request(`${SITE}/_tinytrack/track`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'user-agent': 'Mozilla/5.0 TestBrowser',
					'cf-connecting-ip': '203.0.113.10',
				},
				body: JSON.stringify({ event, domain: 'site.example', websiteId: 'wid_test' }),
				cf: TEST_CF,
			})
		);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		const events = await trackedEvents(calls);
		expect(events).toHaveLength(1);
		expect(events[0].event).toBe(event);
		expect(events[0].country_iso).toBe('DE');
		expect(trackCalls(calls)[0].headers.get('x-tinytrack-ip')).toBe('203.0.113.10');
	});

	it('guards first-party endpoints: 405 wrong methods, 204 OPTIONS, 404 unknown prefix paths', async () => {
		mockFetch({});
		const cases: Array<[string, string, number]> = [
			['POST', '/_tinytrack/tracker.js', 405],
			['GET', '/_tinytrack/track', 405],
			['OPTIONS', '/_tinytrack/track', 204],
			['GET', '/_tinytrack/other', 404],
			['GET', '/_tinytrack', 404],
		];
		for (const [method, path, expected] of cases) {
			const { response, ctx } = await run(new Request(`${SITE}${path}`, { method }));
			await waitOnExecutionContext(ctx);
			expect(response.status, `${method} ${path}`).toBe(expected);
		}
	});
});
