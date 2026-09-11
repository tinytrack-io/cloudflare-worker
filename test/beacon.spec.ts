import { afterEach, describe, expect, it, vi } from 'vitest';
import { forwardBeacon } from '../src/beacon';
import { API_URL, TEST_CF, mockFetch, trackCalls } from './helpers';

afterEach(() => vi.unstubAllGlobals());

function beaconRequest(body: string, cf?: Record<string, unknown>): Request {
	return new Request('https://site.example/_tinytrack/track', {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'user-agent': 'Mozilla/5.0 Browser',
			'cf-connecting-ip': '198.51.100.4',
		},
		body,
		cf,
	});
}

describe('forwardBeacon', () => {
	it.each([{ event: 'server_request' }, { events: [{ event: 'page_view' }, { event: 'server_request' }] }])(
		'rejects reserved server observations submitted as browser beacons: %j', async (body) => {
			const { calls } = mockFetch({});
			const response = await forwardBeacon(beaconRequest(JSON.stringify(body), TEST_CF));
			expect(response.status).toBe(400);
			expect(trackCalls(calls)).toHaveLength(0);
		}
	);
	it('normalizes a single object to a batch and enriches missing geo', async () => {
		const { calls } = mockFetch({
			[API_URL]: () => new Response('{"status":"ok"}', { headers: { 'content-type': 'application/json' } }),
		});
		const response = await forwardBeacon(
			beaconRequest(JSON.stringify({ event: 'session_ping', domain: 'site.example', websiteId: 'wid_test' }), TEST_CF)
		);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: 'ok' });
		const posts = trackCalls(calls);
		expect(posts.length).toBe(1);
		const forwarded = (await posts[0].json()) as { events: Record<string, unknown>[] };
		expect(forwarded.events.length).toBe(1);
		expect(forwarded.events[0].country_iso).toBe('DE');
		expect(forwarded.events[0].city_name).toBe('Berlin');
		expect(forwarded.events[0].latitude).toBe(TEST_CF.latitude);
		expect(posts[0].headers.get('x-tinytrack-ip')).toBe('198.51.100.4');
		expect(posts[0].headers.get('user-agent')).toBe('Mozilla/5.0 Browser');
		expect(posts[0].headers.get('x-tinytrack-proxy')).toBe('cloudflare');
	});

	it('keeps client-supplied geo when present', async () => {
		const { calls } = mockFetch({ [API_URL]: () => new Response('{}') });
		await forwardBeacon(
			beaconRequest(
				JSON.stringify({ events: [{ event: 'page_view', country_iso: 'FR', city_name: 'Paris', latitude: '48.85' }] }),
				TEST_CF
			)
		);

		const forwarded = (await trackCalls(calls)[0].json()) as { events: Record<string, unknown>[] };
		expect(forwarded.events[0].country_iso).toBe('FR');
		expect(forwarded.events[0].city_name).toBe('Paris');
		expect(forwarded.events[0].latitude).toBe('48.85');
		expect(forwarded.events[0].region).toBe('Berlin'); // absent → filled from cf
	});

	it('survives undefined request.cf', async () => {
		const { calls } = mockFetch({ [API_URL]: () => new Response('{}') });
		const response = await forwardBeacon(beaconRequest(JSON.stringify({ event: 'page_view' })));
		expect(response.status).toBe(200);
		const forwarded = (await trackCalls(calls)[0].json()) as { events: Record<string, unknown>[] };
		expect('country_iso' in forwarded.events[0]).toBe(false);
	});

	it('forwards malformed JSON verbatim', async () => {
		const { calls } = mockFetch({
			[API_URL]: () => new Response('{"error":"events array is required"}', { status: 400 }),
		});
		const response = await forwardBeacon(beaconRequest('not-json{'));
		expect(response.status).toBe(400);
		expect(await trackCalls(calls)[0].text()).toBe('not-json{');
	});

	it('propagates upstream status', async () => {
		mockFetch({ [API_URL]: () => new Response('{"error":"ClickHouse ingest failed"}', { status: 500 }) });
		const response = await forwardBeacon(beaconRequest('{"event":"page_view"}'));
		expect(response.status).toBe(500);
	});

	it('returns 502 when the upstream is unreachable', async () => {
		mockFetch({
			[API_URL]: () => {
				throw new Error('connect timeout');
			},
		});
		const response = await forwardBeacon(beaconRequest('{"event":"page_view"}'));
		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({ error: 'upstream unavailable' });
	});
});
