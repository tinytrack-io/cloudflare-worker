import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackPageview } from '../src/pageview';
import { API_URL, TEST_GEO, VERCEL_GEO_HEADERS, configFor, mockFetch, okTrack, trackCalls } from './helpers';

const cfg = configFor();

afterEach(() => vi.unstubAllGlobals());

describe('trackPageview', () => {
	it('posts a batched page_view with geo, forwarded IP, and visitor UA', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });
		const request = new Request('https://site.example/pricing?utm_source=x', {
			headers: {
				'user-agent': 'Mozilla/5.0 TestBrowser',
				referer: 'https://google.com/',
				'accept-language': 'de-DE,de;q=0.9,en;q=0.8',
				'x-real-ip': '203.0.113.9',
				...VERCEL_GEO_HEADERS,
			},
		});

		await trackPageview(request, cfg);

		const posts = trackCalls(calls);
		expect(posts.length).toBe(1);
		const payload = (await posts[0].json()) as { events: Record<string, unknown>[] };
		expect(payload.events.length).toBe(1);
		expect(payload.events[0]).toMatchObject({
			domain: 'site.example',
			websiteId: 'wid_test',
			event: 'page_view',
			name: 'page_view',
			url: 'https://site.example/pricing?utm_source=x',
			referrer: 'https://google.com/',
			languages: 'de-DE',
			country_iso: 'DE',
			region: 'Berlin',
			city_name: 'Berlin',
			latitude: TEST_GEO.latitude,
			longitude: TEST_GEO.longitude,
		});
		expect(posts[0].headers.get('x-tinytrack-ip')).toBe('203.0.113.9');
		expect(posts[0].headers.get('user-agent')).toBe('Mozilla/5.0 TestBrowser');
	});

	it('omits X-TinyTrack-IP and lat/long when the Vercel headers are absent', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });
		await trackPageview(new Request('https://site.example/', { headers: { 'user-agent': 'UA' } }), cfg);

		const posts = trackCalls(calls);
		const event = ((await posts[0].json()) as { events: Record<string, unknown>[] }).events[0];
		expect(event.country_iso).toBe('');
		expect('latitude' in event).toBe(false);
		expect('longitude' in event).toBe(false);
		expect(posts[0].headers.get('x-tinytrack-ip')).toBeNull();
	});

	it('propagates upstream failure as a rejection (caller swallows it)', async () => {
		mockFetch({
			[API_URL]: () => {
				throw new Error('network down');
			},
		});

		await expect(trackPageview(new Request('https://site.example/'), cfg)).rejects.toThrow('network down');
	});
});
