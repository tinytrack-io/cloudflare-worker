import { resolveConfig } from './config';
import { shouldTrackRequest, isHtmlDocumentResponse } from './request-filter';
import { trackPageview } from './pageview';
import { injectScript, isRewritableCharset } from './inject';
import { forwardBeacon } from './beacon';
import { serveTrackerAsset } from './tracker-asset';
import { Env } from './types';

function methodNotAllowed(allow: string): Response {
	return new Response('Method not allowed', { status: 405, headers: { allow } });
}

export const TinyTrackWorker = {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const cfg = resolveConfig(env, request);
		const url = new URL(request.url);
		const pathname = url.pathname.toLowerCase();

		// First-party endpoints — always intercepted, never proxied to origin.
		if (pathname === cfg.scriptPath) {
			if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed('GET, HEAD');
			return serveTrackerAsset(cfg, ctx);
		}
		if (pathname === cfg.trackPath) {
			if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
			if (request.method !== 'POST') return methodNotAllowed('POST');
			return forwardBeacon(request, cfg);
		}
		if (pathname === cfg.prefix || pathname.startsWith(cfg.prefix + '/')) {
			return new Response('Not found', { status: 404 });
		}

		// Transparent proxy. Incoming requests carry redirect: 'manual', so 3xx
		// responses pass through to the browser untouched.
		const originResponse = await fetch(request);

		if (!shouldTrackRequest(request, cfg.prefix) || !isHtmlDocumentResponse(originResponse)) {
			return originResponse;
		}

		if (cfg.websiteId) {
			ctx.waitUntil(
				trackPageview(request, cfg).catch((error) => {
					console.error('[TinyTrack] pageview tracking failed:', error);
				})
			);
		}

		if (!cfg.inject || !cfg.websiteId) return originResponse;
		if (originResponse.status !== 200) return originResponse;
		if (!isRewritableCharset(originResponse)) return originResponse;
		return injectScript(originResponse, cfg);
	},
} satisfies ExportedHandler<Env>;
