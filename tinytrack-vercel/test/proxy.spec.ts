import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTinyTrackProxy } from '../src/proxy';
import { resetTrackerCache } from '../src/tracker-asset';
import { API_URL, ORIGIN, SITE, VERCEL_GEO_HEADERS, mockFetch, okTrack, testContext, testEnv, trackCalls } from './helpers';

const HTML = '<html><head><title>t</title></head><body><p>hi</p></body></html>';

const proxyEnv = { ...testEnv, TINYTRACK_ORIGIN: ORIGIN };
const proxy = createTinyTrackProxy(proxyEnv);

beforeEach(() => resetTrackerCache());
afterEach(() => vi.unstubAllGlobals());

function htmlRoute(body = HTML, status = 200, headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8' }) {
	return () => new Response(body, { status, headers });
}

function documentRequest(path: string, init: RequestInit = {}): Request {
	return new Request(`${SITE}${path}`, {
		...init,
		headers: {
			'sec-fetch-dest': 'document',
			'user-agent': 'Mozilla/5.0 TestBrowser',
			'x-real-ip': '203.0.113.10',
			...VERCEL_GEO_HEADERS,
			...(init.headers as Record<string, string> | undefined),
		},
	});
}

async function run(request: Request, handler = proxy) {
	const { context, settled } = testContext();
	const response = await handler(request, context);
	await settled();
	return response;
}

describe('createTinyTrackProxy', () => {
	it('injects the script and tracks one pageview for an HTML 200', async () => {
		const { calls } = mockFetch({ [`${ORIGIN}/`]: htmlRoute(), [API_URL]: okTrack });

		const response = await run(documentRequest('/'));
		const body = await response.text();

		expect(response.status).toBe(200);
		expect(body).toContain('data-skip-initial="true"');
		expect(body).toContain('src="/_tinytrack/tracker.js"');

		const posts = trackCalls(calls);
		expect(posts.length).toBe(1);
		const payload = (await posts[0].json()) as { events: Record<string, unknown>[] };
		expect(payload.events[0].event).toBe('page_view');
		expect(payload.events[0].url).toBe(`${SITE}/`);
	});

	it('forwards to the origin host while preserving path, query, and visitor host', async () => {
		const { calls } = mockFetch({ [`${ORIGIN}/blog/post`]: htmlRoute(), [API_URL]: okTrack });

		await run(documentRequest('/blog/post?page=2'));

		const forwarded = calls.find((c) => c.url.startsWith(ORIGIN))!;
		expect(forwarded.url).toBe(`${ORIGIN}/blog/post?page=2`);
		expect(forwarded.headers.get('x-forwarded-host')).toBe('site.example');
	});

	it('tracks but does NOT inject an HTML 404 (snippet parity)', async () => {
		const { calls } = mockFetch({
			[`${ORIGIN}/missing`]: htmlRoute('<html><head></head><body>not found</body></html>', 404),
			[API_URL]: okTrack,
		});

		const response = await run(documentRequest('/missing'));
		const body = await response.text();

		expect(response.status).toBe(404);
		expect(body).not.toContain('data-skip-initial');
		expect(trackCalls(calls).length).toBe(1);
	});

	it('passes static assets through untouched, no tracking', async () => {
		const { calls } = mockFetch({
			[`${ORIGIN}/app.css`]: () => new Response('body{color:red}', { headers: { 'content-type': 'text/css' } }),
		});

		const response = await run(documentRequest('/app.css', { headers: { 'sec-fetch-dest': 'style' } }));

		expect(response.status).toBe(200);
		expect(await response.text()).toBe('body{color:red}');
		expect(trackCalls(calls).length).toBe(0);
	});

	it('passes redirects through untouched, no tracking', async () => {
		const { calls } = mockFetch({
			[`${ORIGIN}/old`]: () => new Response(null, { status: 302, headers: { location: `${SITE}/new` } }),
		});

		const response = await run(new Request(`${SITE}/old`, { redirect: 'manual', headers: { 'sec-fetch-dest': 'document' } }));

		expect(response.status).toBe(302);
		expect(response.headers.get('location')).toBe(`${SITE}/new`);
		expect(trackCalls(calls).length).toBe(0);
	});

	it('skips injection for non-UTF-8 pages but still tracks', async () => {
		const { calls } = mockFetch({
			[`${ORIGIN}/sjis`]: htmlRoute('<html><head></head><body>x</body></html>', 200, { 'content-type': 'text/html; charset=shift_jis' }),
			[API_URL]: okTrack,
		});

		const response = await run(documentRequest('/sjis'));

		expect(await response.text()).not.toContain('data-skip-initial');
		expect(trackCalls(calls).length).toBe(1);
	});

	it('tracks without rewriting when INJECT_SCRIPT=false', async () => {
		const { calls } = mockFetch({ [`${ORIGIN}/`]: htmlRoute(), [API_URL]: okTrack });
		const noInject = createTinyTrackProxy({ ...proxyEnv, INJECT_SCRIPT: 'false' });

		const response = await run(documentRequest('/'), noInject);

		expect(await response.text()).toBe(HTML);
		expect(trackCalls(calls).length).toBe(1);
	});

	it('is a pure proxy when TINYTRACK_WEBSITE_ID is missing', async () => {
		const { calls } = mockFetch({ [`${ORIGIN}/`]: htmlRoute() });
		const anonymous = createTinyTrackProxy({ ...proxyEnv, TINYTRACK_WEBSITE_ID: '' });

		const response = await run(documentRequest('/'), anonymous);

		expect(response.status).toBe(200);
		expect(await response.text()).toBe(HTML);
		expect(trackCalls(calls).length).toBe(0);
	});

	it('survives an unreachable ingest API without affecting the visitor', async () => {
		mockFetch({
			[`${ORIGIN}/`]: htmlRoute(),
			[API_URL]: () => {
				throw new Error('down');
			},
		});
		const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

		const response = await run(documentRequest('/'));

		expect(response.status).toBe(200);
		expect(await response.text()).toContain('data-skip-initial');
		errors.mockRestore();
	});

	it('streams a POST body through to the origin without tracking it', async () => {
		const { calls } = mockFetch({
			[`${ORIGIN}/checkout`]: async (req) => new Response(await req.text(), { headers: { 'content-type': 'application/json' } }),
		});

		const response = await run(
			new Request(`${SITE}/checkout`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ sku: 'abc' }),
			})
		);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ sku: 'abc' });
		expect(trackCalls(calls).length).toBe(0);
	});

	it('serves first-party endpoints without touching the origin', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });

		const response = await run(
			new Request(`${SITE}/_tinytrack/track`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', ...VERCEL_GEO_HEADERS },
				body: JSON.stringify({ event: 'external_link' }),
			})
		);

		expect(response.status).toBe(200);
		expect(calls.some((c) => c.url.startsWith(ORIGIN))).toBe(false);
	});

	it('fails loudly when no origin is configured', async () => {
		mockFetch({});
		const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
		const unconfigured = createTinyTrackProxy({ ...testEnv, TINYTRACK_ORIGIN: '' });

		const response = await run(documentRequest('/'), unconfigured);

		expect(response.status).toBe(500);
		expect(errors).toHaveBeenCalled();
		errors.mockRestore();
	});
});
