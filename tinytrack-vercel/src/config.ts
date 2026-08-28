import { requestHostname } from './geo';
import { Env } from './types';

export interface Config {
	websiteId: string;
	domain: string;
	apiUrl: string;
	trackerUpstreamUrl: string;
	inject: boolean;
	prefix: string;
	scriptPath: string;
	trackPath: string;
	/** Proxy mode only. Empty in middleware mode, where Vercel routes to the app itself. */
	origin: string;
}

const API_URL = 'https://tinytrack.io/api/track';
const TRACKER_UPSTREAM_URL = 'https://tinytrack.io/tracker.js';

function normalizePrefix(prefix: string): string {
	let p = prefix.trim();
	if (!p.startsWith('/')) p = '/' + p;
	p = p.replace(/\/+$/, '');
	return p === '' ? '/_tinytrack' : p.toLowerCase();
}

/**
 * Read configuration off `process.env`. `NEXT_PUBLIC_*` is accepted as a
 * fallback so a Next.js app can define each value once and use it both in
 * middleware and in the `<script>` tag it renders.
 */
export function readEnv(source: Record<string, string | undefined> = process.env): Env {
	return {
		TINYTRACK_WEBSITE_ID: source.TINYTRACK_WEBSITE_ID || source.NEXT_PUBLIC_TINYTRACK_WEBSITE_ID,
		TINYTRACK_DOMAIN: source.TINYTRACK_DOMAIN || source.NEXT_PUBLIC_TINYTRACK_DOMAIN,
		INJECT_SCRIPT: source.INJECT_SCRIPT,
		TINYTRACK_PATH_PREFIX: source.TINYTRACK_PATH_PREFIX || source.NEXT_PUBLIC_TINYTRACK_PATH_PREFIX,
		TINYTRACK_ORIGIN: source.TINYTRACK_ORIGIN,
	};
}

/**
 * Build the runtime config. `source` supplies the hostname the domain falls
 * back to: pass the incoming `Request` in middleware, or a plain host string
 * (`headers().get('host')`) when rendering the tag server-side. With neither,
 * set TINYTRACK_DOMAIN explicitly.
 */
export function resolveConfig(env: Env, source?: Request | string): Config {
	const prefix = normalizePrefix(env.TINYTRACK_PATH_PREFIX || '/_tinytrack');
	return {
		websiteId: env.TINYTRACK_WEBSITE_ID || '',
		domain: env.TINYTRACK_DOMAIN || (source ? requestHostname(source).replace(/^www\./, '') : ''),
		apiUrl: API_URL,
		trackerUpstreamUrl: TRACKER_UPSTREAM_URL,
		inject: env.INJECT_SCRIPT !== 'false',
		prefix,
		scriptPath: prefix + '/tracker.js',
		trackPath: prefix + '/track',
		origin: (env.TINYTRACK_ORIGIN || '').replace(/\/+$/, ''),
	};
}
