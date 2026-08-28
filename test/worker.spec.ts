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
	it('injects the script and tracks one pageview for an HTML 200', async () => {
		const { calls } = mockFetch({ [`${SITE}/`]: htmlRoute(), [API_URL]: okTrack });

		const { response, ctx } = await run(documentRequest('/'));
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		expect(body).toContain('data-skip-initial="true"');
		expect(body).toContain('src="/_tinytrack/tracker.js"');

		const posts = trackCalls(calls);
		expect(posts.length).toBe(1);
		const payload = (await posts[0].json()) as { events: Record<string, unknown>[] };
		expect(payload.events[0].event).toBe('page_view');
		expect(payload.events[0].url).toBe(`${SITE}/`);
		expect(posts[0].headers.get('x-tinytrack-ip')).toBe('203.0.113.10');
		expect(posts[0].headers.get('user-agent')).toBe('Mozilla/5.0 TestBrowser');
	});

	it('tracks but does NOT inject an HTML 404 (snippet parity)', async () => {
		const { calls } = mockFetch({
			[`${SITE}/missing`]: htmlRoute('<html><head></head><body>not found</body></html>', 404),
			[API_URL]: okTrack,
		});

		const { response, ctx } = await run(documentRequest('/missing'));
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(404);
		expect(body).not.toContain('data-skip-initial');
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

	it('skips injection for non-UTF-8 pages but still tracks', async () => {
		const { calls } = mockFetch({
			[`${SITE}/sjis`]: htmlRoute('<html><head></head><body>x</body></html>', 200, {
				'content-type': 'text/html; charset=shift_jis',
			}),
			[API_URL]: okTrack,
		});

		const { response, ctx } = await run(documentRequest('/sjis'));
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(body).not.toContain('data-skip-initial');
		expect(trackCalls(calls).length).toBe(1);
	});

	it('tracks without rewriting when INJECT_SCRIPT=false', async () => {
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
		mockFetch({
			[`${SITE}/`]: htmlRoute(),
			[API_URL]: () => {
				throw new Error('down');
			},
		});

		const { response, ctx } = await run(documentRequest('/'));
		const body = await response.text();
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		expect(body).toContain('data-skip-initial');
	});

	it('forwards first-party beacons with enrichment', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });

		const { response, ctx } = await run(
			new Request(`${SITE}/_tinytrack/track`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'user-agent': 'Mozilla/5.0 TestBrowser',
					'cf-connecting-ip': '203.0.113.10',
				},
				body: JSON.stringify({ event: 'external_link', domain: 'site.example', websiteId: 'wid_test' }),
				cf: TEST_CF,
			})
		);
		await waitOnExecutionContext(ctx);

		expect(response.status).toBe(200);
		const events = await trackedEvents(calls);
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
