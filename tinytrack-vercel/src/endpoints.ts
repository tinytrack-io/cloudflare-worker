import { Config } from './config';
import { forwardBeacon } from './beacon';
import { serveTrackerAsset } from './tracker-asset';

function methodNotAllowed(allow: string): Response {
	return new Response('Method not allowed', { status: 405, headers: { allow } });
}

/**
 * The first-party endpoints under the configured prefix. Returns `null` when
 * the request is not one of them, so callers fall through to the app/origin.
 */
export async function handleFirstPartyRequest(request: Request, cfg: Config): Promise<Response | null> {
	const pathname = new URL(request.url).pathname.toLowerCase();

	if (pathname === cfg.scriptPath) {
		if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');
		return serveTrackerAsset(cfg);
	}
	if (pathname === cfg.trackPath) {
		if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
		if (request.method !== 'POST') return methodNotAllowed('POST');
		return forwardBeacon(request, cfg);
	}
	if (pathname === cfg.prefix || pathname.startsWith(cfg.prefix + '/')) {
		return new Response('Not found', { status: 404 });
	}
	return null;
}
