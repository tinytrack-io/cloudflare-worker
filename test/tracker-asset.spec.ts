import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { serveTrackerAsset } from '../src/tracker-asset';
import { API_ORIGIN, configFor, mockFetch } from './helpers';

const SCRIPT_BODY = '(function(){/* tracker */})();';

afterEach(() => vi.unstubAllGlobals());

// caches.default persists across tests in a file, so each test uses its own
// upstream URL to avoid cache hits leaking between cases.
function cfgWithTracker(name: string) {
	const url = `${API_ORIGIN}/${name}.js`;
	return { url, cfg: { ...configFor(), trackerUpstreamUrl: url } };
}

describe('serveTrackerAsset', () => {
	it('fetches upstream once, then serves from the cache', async () => {
		const { url, cfg } = cfgWithTracker('tracker-cached');
		const { calls } = mockFetch({ [url]: () => new Response(SCRIPT_BODY) });

		const ctx1 = createExecutionContext();
		const first = await serveTrackerAsset(cfg, ctx1);
		expect(first.status).toBe(200);
		expect(await first.text()).toBe(SCRIPT_BODY);
		expect(first.headers.get('content-type')).toContain('application/javascript');
		expect(first.headers.get('cache-control')).toBe('public, max-age=3600');
		await waitOnExecutionContext(ctx1); // let cache.put settle

		const ctx2 = createExecutionContext();
		const second = await serveTrackerAsset(cfg, ctx2);
		expect(second.status).toBe(200);
		expect(await second.text()).toBe(SCRIPT_BODY);
		await waitOnExecutionContext(ctx2);

		expect(calls.filter((c) => c.url === url).length).toBe(1);
	});

	it('returns an uncached 502 when the upstream errors', async () => {
		const { url, cfg } = cfgWithTracker('tracker-500');
		mockFetch({ [url]: () => new Response('boom', { status: 500 }) });

		const ctx = createExecutionContext();
		const response = await serveTrackerAsset(cfg, ctx);
		expect(response.status).toBe(502);
		expect(response.headers.get('cache-control')).toBe('no-store');
		await waitOnExecutionContext(ctx);
	});

	it('returns 502 when the upstream is unreachable', async () => {
		const { url, cfg } = cfgWithTracker('tracker-down');
		mockFetch({
			[url]: () => {
				throw new Error('down');
			},
		});

		const ctx = createExecutionContext();
		const response = await serveTrackerAsset(cfg, ctx);
		expect(response.status).toBe(502);
		await waitOnExecutionContext(ctx);
	});
});
