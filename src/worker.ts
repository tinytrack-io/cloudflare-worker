import { resolveConfig } from './config';
import { trackServerRequest } from './server-request';
import { shouldTrackRequest, isHtmlDocumentResponse } from './request-filter';
import { injectScript, isRewritableCharset } from './inject';
import { forwardBeacon } from './beacon';
import { serveTrackerAsset } from './tracker-asset';
import { debugLog } from './debug';
import { Env } from './types';

function methodNotAllowed(allow: string): Response {
	return new Response('Method not allowed', { status: 405, headers: { allow } });
}

export const TinyTrackWorker = {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const cfg = resolveConfig(env, request);
		const url = new URL(request.url);
		const pathname = url.pathname.toLowerCase();
		const dbg = cfg.debug;

		// First-party endpoints — always intercepted, never proxied to origin.
		if (pathname === cfg.scriptPath) {
			debugLog(dbg, 'matched script path, serving tracker asset', { pathname });
			if (request.method !== 'GET' && request.method !== 'HEAD') {
				debugLog(dbg, 'rejecting script request: method not allowed', { method: request.method });
				return methodNotAllowed('GET, HEAD');
			}
			return serveTrackerAsset(ctx);
		}
		if (pathname === cfg.trackPath) {
			debugLog(dbg, 'matched track path, forwarding beacon', { pathname });
			if (request.method === 'OPTIONS') {
				debugLog(dbg, 'answering beacon preflight');
				return new Response(null, { status: 204 });
			}
			if (request.method !== 'POST') {
				debugLog(dbg, 'rejecting beacon: method not allowed', { method: request.method });
				return methodNotAllowed('POST');
			}
			return forwardBeacon(request);
		}
		if (pathname === cfg.prefix || pathname.startsWith(cfg.prefix + '/')) {
			debugLog(dbg, 'unknown first-party path, returning 404', { pathname });
			return new Response('Not found', { status: 404 });
		}

		// Transparent proxy. Incoming requests carry redirect: 'manual', so 3xx
		// responses pass through to the browser untouched.
		const originResponse = await fetch(request);

		const shouldTrack = shouldTrackRequest(request, cfg.prefix);
		const isHtmlDocument = isHtmlDocumentResponse(originResponse);

		if (isHtmlDocument) {
			debugLog(dbg, 'request received', { method: request.method, url: request.url });
			debugLog(dbg, 'env vars', {
				TINYTRACK_WEBSITE_ID: env.TINYTRACK_WEBSITE_ID,
				TINYTRACK_DOMAIN: env.TINYTRACK_DOMAIN,
				TINYTRACK_SERVER_REQUESTS: env.TINYTRACK_SERVER_REQUESTS,
				INJECT_SCRIPT: env.INJECT_SCRIPT,
				TINYTRACK_PATH_PREFIX: env.TINYTRACK_PATH_PREFIX,
				TINYTRACK_DEBUG: env.TINYTRACK_DEBUG,
			});
			debugLog(dbg, 'config resolved', {
				websiteId: cfg.websiteId,
				domain: cfg.domain,
				serverRequests: cfg.serverRequests,
				inject: cfg.inject,
				prefix: cfg.prefix,
			});
			debugLog(dbg, 'origin responded', {
				status: originResponse.status,
				contentType: originResponse.headers.get('content-type'),
			});
		}

		if (!shouldTrack || !isHtmlDocument) {
			if (isHtmlDocument) debugLog(dbg, 'skipping tracking: request not trackable', { shouldTrack });
			return originResponse;
		}

		if (cfg.websiteId && cfg.serverRequests) {
			debugLog(dbg, 'queueing server_request');
			ctx.waitUntil(
				trackServerRequest(request, cfg).catch((error: unknown) => {
					console.error('[TinyTrack] server_request failed:', error instanceof Error ? error.message : 'unknown error');
				})
			);
		}

		if (!cfg.inject || !cfg.websiteId) {
			debugLog(dbg, 'skipping script injection', { inject: cfg.inject, websiteId: cfg.websiteId });
			return originResponse;
		}
		if (originResponse.status !== 200) {
			debugLog(dbg, 'skipping script injection: origin status is not 200', { status: originResponse.status });
			return originResponse;
		}
		if (!isRewritableCharset(originResponse)) {
			debugLog(dbg, 'skipping script injection: charset not rewritable', {
				contentType: originResponse.headers.get('content-type'),
			});
			return originResponse;
		}
		debugLog(dbg, 'running script injection (suppressed during streaming if the page already has tracker.js)');
		return injectScript(originResponse, cfg);
	},
} satisfies ExportedHandler<Env>;
