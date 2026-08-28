import { afterEach, describe, expect, it, vi } from 'vitest';
import { forwardBeacon } from '../src/beacon';
import { API_URL, TEST_GEO, VERCEL_GEO_HEADERS, configFor, mockFetch, trackCalls } from './helpers';

const cfg = configFor();

afterEach(() => vi.unstubAllGlobals());

function beaconRequest(body: string, geo = true): Request {
	return new Request('https://site.example/_tinytrack/track', {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'user-agent': 'Mozilla/5.0 Browser',
			'x-real-ip': '198.51.100.4',
			...(geo ? VERCEL_GEO_HEADERS : {}),
		},
		body,
	});
}

describe('forwardBeacon', () => {
	it('normalizes a single object to a batch and enriches missing geo', async () => {
		const { calls } = mockFetch({
			[API_URL]: () => new Response('{"status":"ok"}', { headers: { 'content-type': 'application/json' } }),
		});
		const response = await forwardBeacon(
			beaconRequest(JSON.stringify({ event: 'session_ping', domain: 'site.example', websiteId: 'wid_test' })),
			cfg
		);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ status: 'ok' });
		const posts = trackCalls(calls);
		expect(posts.length).toBe(1);
		const forwarded = (await posts[0].json()) as { events: Record<string, unknown>[] };
		expect(forwarded.events.length).toBe(1);
		expect(forwarded.events[0].country_iso).toBe('DE');
		expect(forwarded.events[0].city_name).toBe('Berlin');
		expect(forwarded.events[0].latitude).toBe(TEST_GEO.latitude);
		expect(posts[0].headers.get('x-tinytrack-ip')).toBe('198.51.100.4');
		expect(posts[0].headers.get('user-agent')).toBe('Mozilla/5.0 Browser');
	});

	it('keeps client-supplied geo when present', async () => {
		const { calls } = mockFetch({ [API_URL]: () => new Response('{}') });
		await forwardBeacon(
			beaconRequest(JSON.stringify({ events: [{ event: 'page_view', country_iso: 'FR', city_name: 'Paris', latitude: '48.85' }] })),
			cfg
		);

		const forwarded = (await trackCalls(calls)[0].json()) as { events: Record<string, unknown>[] };
		expect(forwarded.events[0].country_iso).toBe('FR');
		expect(forwarded.events[0].city_name).toBe('Paris');
		expect(forwarded.events[0].latitude).toBe('48.85');
		expect(forwarded.events[0].region).toBe('Berlin'); // absent → filled from the Vercel headers
	});

	it('survives a request with no geo headers', async () => {
		const { calls } = mockFetch({ [API_URL]: () => new Response('{}') });
		const response = await forwardBeacon(beaconRequest(JSON.stringify({ event: 'page_view' }), false), cfg);
		expect(response.status).toBe(200);
		const forwarded = (await trackCalls(calls)[0].json()) as { events: Record<string, unknown>[] };
		expect('country_iso' in forwarded.events[0]).toBe(false);
	});

	it('forwards malformed JSON verbatim', async () => {
		const { calls } = mockFetch({
			[API_URL]: () => new Response('{"error":"events array is required"}', { status: 400 }),
		});
		const response = await forwardBeacon(beaconRequest('not-json{'), cfg);
		expect(response.status).toBe(400);
		expect(await trackCalls(calls)[0].text()).toBe('not-json{');
	});

	it('propagates upstream status', async () => {
		mockFetch({ [API_URL]: () => new Response('{"error":"ClickHouse ingest failed"}', { status: 500 }) });
		const response = await forwardBeacon(beaconRequest('{"event":"page_view"}'), cfg);
		expect(response.status).toBe(500);
	});

	it('returns 502 when the upstream is unreachable', async () => {
		mockFetch({
			[API_URL]: () => {
				throw new Error('connect timeout');
			},
		});
		const response = await forwardBeacon(beaconRequest('{"event":"page_view"}'), cfg);
		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({ error: 'upstream unavailable' });
	});
});
