import { vi } from 'vitest';
import { Env } from '../src/types';
import { resolveConfig, Config } from '../src/config';

export const API_ORIGIN = 'https://tinytrack.io';
export const API_URL = `${API_ORIGIN}/api/track`;
export const SITE = 'https://site.example';

export const testEnv: Env = {
	TINYTRACK_WEBSITE_ID: 'wid_test',
	TINYTRACK_DOMAIN: 'site.example',
};

export function configFor(env: Env = testEnv, url = `${SITE}/`): Config {
	return resolveConfig(env, new Request(url));
}

export const TEST_CF = {
	country: 'DE',
	region: 'Berlin',
	city: 'Berlin',
	latitude: '52.52000',
	longitude: '13.40500',
};

type RouteHandler = (req: Request) => Response | Promise<Response>;

/**
 * Replace the global fetch with a routed mock keyed by `origin + pathname`.
 * Every outbound call is recorded as a clone in `calls` (bodies readable in
 * assertions); unrouted URLs throw. Restore with vi.unstubAllGlobals().
 */
export function mockFetch(routes: Record<string, RouteHandler>) {
	const calls: Request[] = [];
	vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
		const req = input instanceof Request && !init ? input : new Request(input, init);
		calls.push(req.clone());
		const url = new URL(req.url);
		const handler = routes[url.origin + url.pathname];
		if (!handler) throw new Error(`Unmocked fetch: ${url.origin}${url.pathname}`);
		return handler(req);
	});
	return { calls };
}

export function trackCalls(calls: Request[]): Request[] {
	return calls.filter((c) => c.url === API_URL && c.method === 'POST');
}

export async function trackedEvents(calls: Request[]): Promise<Record<string, unknown>[]> {
	const posts = trackCalls(calls);
	const batches = await Promise.all(posts.map(async (c) => (JSON.parse(await c.text()) as { events: Record<string, unknown>[] }).events));
	return batches.flat();
}

export const okTrack: RouteHandler = () =>
	new Response('{"status":"ok"}', { headers: { 'content-type': 'application/json' } });
