import { Env } from './types';

export interface Config {
	websiteId: string;
	domain: string;
	serverRequests: boolean;
	inject: boolean;
	prefix: string;
	scriptPath: string;
	trackPath: string;
	debug: boolean;
}

export const API_URL = 'https://tinytrack.io/api/track';
export const TRACKER_UPSTREAM_URL = 'https://tinytrack.io/tracker.js';

function normalizePrefix(prefix: string): string {
	let p = prefix.trim();
	if (!p.startsWith('/')) p = '/' + p;
	p = p.replace(/\/+$/, '');
	return p === '' ? '/_tinytrack' : p.toLowerCase();
}

export function resolveConfig(env: Env, request: Request): Config {
	const hostname = new URL(request.url).hostname;
	const prefix = normalizePrefix(env.TINYTRACK_PATH_PREFIX || '/_tinytrack');
	return {
		websiteId: env.TINYTRACK_WEBSITE_ID || '',
		domain: env.TINYTRACK_DOMAIN || hostname.replace(/^www\./, ''),
		serverRequests: env.TINYTRACK_SERVER_REQUESTS !== 'false',
		inject: env.INJECT_SCRIPT !== 'false',
		prefix,
		scriptPath: prefix + '/tracker.js',
		trackPath: prefix + '/track',
		debug: env.TINYTRACK_DEBUG === 'true',
	};
}
