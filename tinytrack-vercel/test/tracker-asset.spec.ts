import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetTrackerCache, serveTrackerAsset } from '../src/tracker-asset';
import { API_ORIGIN, configFor, mockFetch } from './helpers';

const SCRIPT_BODY = '(function(){/* tracker */})();';

beforeEach(() => resetTrackerCache());
afterEach(() => vi.unstubAllGlobals());

function cfgWithTracker(name: string) {
	const url = `${API_ORIGIN}/${name}.js`;
	return { url, cfg: { ...configFor(), trackerUpstreamUrl: url } };
}

describe('serveTrackerAsset', () => {
	it('fetches upstream once, then serves from the per-isolate cache', async () => {
		const { url, cfg } = cfgWithTracker('tracker-cached');
		const { calls } = mockFetch({ [url]: () => new Response(SCRIPT_BODY) });

		const first = await serveTrackerAsset(cfg);
		expect(first.status).toBe(200);
		expect(await first.text()).toBe(SCRIPT_BODY);
		expect(first.headers.get('content-type')).toContain('application/javascript');
		expect(first.headers.get('cache-control')).toContain('max-age=3600');

		const second = await serveTrackerAsset(cfg);
		expect(second.status).toBe(200);
		expect(await second.text()).toBe(SCRIPT_BODY);

		expect(calls.filter((c) => c.url === url).length).toBe(1);
	});

	it('collapses concurrent misses into one upstream fetch', async () => {
		const { url, cfg } = cfgWithTracker('tracker-stampede');
		const { calls } = mockFetch({ [url]: async () => new Response(SCRIPT_BODY) });

		const responses = await Promise.all([serveTrackerAsset(cfg), serveTrackerAsset(cfg), serveTrackerAsset(cfg)]);

		expect(await Promise.all(responses.map((r) => r.text()))).toEqual([SCRIPT_BODY, SCRIPT_BODY, SCRIPT_BODY]);
		expect(calls.filter((c) => c.url === url).length).toBe(1);
	});

	it('returns an uncached 502 when the upstream errors', async () => {
		const { url, cfg } = cfgWithTracker('tracker-500');
		const { calls } = mockFetch({ [url]: () => new Response('boom', { status: 500 }) });

		const response = await serveTrackerAsset(cfg);
		expect(response.status).toBe(502);
		expect(response.headers.get('cache-control')).toBe('no-store');

		// A failure must not poison the cache: the next request retries.
		expect((await serveTrackerAsset(cfg)).status).toBe(502);
		expect(calls.filter((c) => c.url === url).length).toBe(2);
	});

	it('returns 502 when the upstream is unreachable', async () => {
		const { url, cfg } = cfgWithTracker('tracker-down');
		mockFetch({
			[url]: () => {
				throw new Error('down');
			},
		});

		const response = await serveTrackerAsset(cfg);
		expect(response.status).toBe(502);
		expect(await response.text()).toContain('unavailable');
	});
});
