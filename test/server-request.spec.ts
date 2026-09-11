import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackServerRequest } from '../src/server-request';
import { trackPageview } from '../src/index';
import { API_URL, TEST_CF, configFor, mockFetch, okTrack, trackCalls } from './helpers';

const cfg = configFor();

afterEach(() => vi.unstubAllGlobals());

describe('trackServerRequest', () => {
	it('posts a batched server_request without geo, with forwarded IP and visitor UA', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });
		const request = new Request('https://site.example/pricing?utm_source=x', {
			headers: {
				'user-agent': 'Mozilla/5.0 TestBrowser',
				referer: 'https://google.com/',
				'accept-language': 'de-DE,de;q=0.9,en;q=0.8',
				'cf-connecting-ip': '203.0.113.9',
			},
			cf: TEST_CF,
		});

		await trackServerRequest(request, cfg);

		const posts = trackCalls(calls);
		expect(posts.length).toBe(1);
		const payload = (await posts[0].json()) as { events: Record<string, unknown>[] };
		expect(payload.events.length).toBe(1);
		expect(payload.events[0]).toEqual({
			domain: 'site.example',
			websiteId: 'wid_test',
			event: 'server_request',
			name: 'server_request',
			url: 'https://site.example/pricing?utm_source=x',
			referrer: 'https://google.com/',
			languages: 'de-DE',
		});
		expect(posts[0].headers.get('x-tinytrack-ip')).toBe('203.0.113.9');
		expect(posts[0].headers.get('user-agent')).toBe('Mozilla/5.0 TestBrowser');
		expect(posts[0].headers.get('x-tinytrack-proxy')).toBe('cloudflare');
		expect(posts[0].redirect).toBe('manual');
	});

	it('omits X-TinyTrack-IP and geo when visitor metadata is absent', async () => {
		const { calls } = mockFetch({ [API_URL]: okTrack });
		await trackServerRequest(new Request('https://site.example/', { headers: { 'user-agent': 'UA' } }), cfg);

		const posts = trackCalls(calls);
		const event = ((await posts[0].json()) as { events: Record<string, unknown>[] }).events[0];
		expect(event.country_iso).toBeUndefined();
		expect('latitude' in event).toBe(false);
		expect('longitude' in event).toBe(false);
		expect(posts[0].headers.get('x-tinytrack-ip')).toBeNull();
		expect(posts[0].headers.get('x-tinytrack-proxy')).toBe('cloudflare');
	});

	it('keeps the old public helper as an alias for server observations', () => {
		expect(trackPageview).toBe(trackServerRequest);
	});

	it.each([302, 503])('releases an HTTP %s response and rejects without reading or logging its body', async status => {
		const cancel = vi.fn();
		mockFetch({ [API_URL]: () => new Response(new ReadableStream({ cancel }), { status }) });
		await expect(trackServerRequest(new Request('https://site.example/'), cfg)).rejects.toThrow('HTTP ' + status);
		expect(cancel).toHaveBeenCalledOnce();
	});

	it('propagates upstream failure as a rejection (caller swallows it)', async () => {
		mockFetch({
			[API_URL]: () => {
				throw new Error('network down');
			},
		});

		await expect(trackServerRequest(new Request('https://site.example/'), cfg)).rejects.toThrow('network down');
	});
});
