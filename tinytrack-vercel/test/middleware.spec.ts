import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTinyTrackMiddleware } from '../src/middleware';
import { resetTrackerCache } from '../src/tracker-asset';
import { API_ORIGIN, API_URL, SITE, VERCEL_GEO_HEADERS, mockFetch, okTrack, testContext, testEnv, trackCalls, trackedEvents } from './helpers';

const middleware = createTinyTrackMiddleware(testEnv);

beforeEach(() => resetTrackerCache());
afterEach(() => vi.unstubAllGlobals());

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

async function run(request: Request, handler = middleware) {
	const { context, settled } = testContext();
	const response = await handler(request, context);
	await settled();
	return response;
}

describe('createTinyTrackMiddleware', () => {
	it('continues to the app and tracks one pageview for a document request', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });

		const response = await run(documentRequest('/pricing'));

		expect(response).toBeUndefined();
		const posts = trackCalls(calls);
		expect(posts.length).toBe(1);
		const payload = (await posts[0].json()) as { events: Record<string, unknown>[] };
		expect(payload.events[0].event).toBe('page_view');
		expect(payload.events[0].url).toBe(`${SITE}/pricing`);
		expect(payload.events[0].country_iso).toBe('DE');
		expect(posts[0].headers.get('x-tinytrack-ip')).toBe('203.0.113.10');
		expect(posts[0].headers.get('user-agent')).toBe('Mozilla/5.0 TestBrowser');
	});

	it('does not track static assets or RSC navigations', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });

		expect(await run(documentRequest('/app.css', { headers: { 'sec-fetch-dest': 'style' } }))).toBeUndefined();
		expect(await run(documentRequest('/pricing', { headers: { rsc: '1' } }))).toBeUndefined();
		expect(await run(documentRequest('/api/orders'))).toBeUndefined();

		expect(trackCalls(calls).length).toBe(0);
	});

	it('is inert without a website id', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });
		const inert = createTinyTrackMiddleware({ ...testEnv, TINYTRACK_WEBSITE_ID: '' });

		expect(await run(documentRequest('/'), inert)).toBeUndefined();
		expect(trackCalls(calls).length).toBe(0);
	});

	it('never surfaces an ingest failure to the visitor', async () => {
		mockFetch({
			[API_URL]: () => {
				throw new Error('down');
			},
		});
		const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

		expect(await run(documentRequest('/'))).toBeUndefined();
		expect(errors).toHaveBeenCalledWith('[TinyTrack] pageview tracking failed:', expect.any(Error));
		errors.mockRestore();
	});

	it('awaits the pageview when the platform offers no waitUntil', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });

		expect(await middleware(documentRequest('/'))).toBeUndefined();
		expect(trackCalls(calls).length).toBe(1);
	});

	it('serves tracker.js first-party', async () => {
		mockFetch({ [`${API_ORIGIN}/tracker.js`]: () => new Response('/* tracker */') });

		const response = await run(new Request(`${SITE}/_tinytrack/tracker.js`));

		expect(response?.status).toBe(200);
		expect(response?.headers.get('content-type')).toContain('application/javascript');
		expect(await response?.text()).toBe('/* tracker */');
	});

	it('forwards first-party beacons with enrichment', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });

		const response = await run(
			new Request(`${SITE}/_tinytrack/track`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					'user-agent': 'Mozilla/5.0 TestBrowser',
					'x-real-ip': '203.0.113.10',
					...VERCEL_GEO_HEADERS,
				},
				body: JSON.stringify({ event: 'external_link', domain: 'site.example', websiteId: 'wid_test' }),
			})
		);

		expect(response?.status).toBe(200);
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
			const response = await run(new Request(`${SITE}${path}`, { method }));
			expect(response?.status, `${method} ${path}`).toBe(expected);
		}
	});

	it('honors a custom path prefix', async () => {
		mockFetch({ [`${API_ORIGIN}/tracker.js`]: () => new Response('/* tracker */') });
		const custom = createTinyTrackMiddleware({ ...testEnv, TINYTRACK_PATH_PREFIX: '/stats' });

		expect((await run(new Request(`${SITE}/stats/tracker.js`), custom))?.status).toBe(200);
		expect(await run(documentRequest('/_tinytrack/tracker.js'), custom)).toBeUndefined();
	});
});
