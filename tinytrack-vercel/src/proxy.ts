import { readEnv, resolveConfig } from './config';
import { handleFirstPartyRequest } from './endpoints';
import { injectScript, isRewritableCharset } from './inject';
import { recordPageview } from './middleware';
import { isHtmlDocumentResponse, shouldTrackRequest } from './request-filter';
import { Env, RuntimeContext } from './types';

export type TinyTrackProxy = (request: Request, context?: RuntimeContext) => Promise<Response>;

/**
 * A transparent reverse proxy — the closest analogue of the Cloudflare worker.
 * Deploy it as a catch-all Vercel function in front of an external origin
 * (`TINYTRACK_ORIGIN`) and it counts pageviews *and* injects the tracker tag,
 * because here the response passes through this code.
 *
 * Do not point this at the deployment that runs it: the proxy would fetch
 * itself in a loop.
 */
export function createTinyTrackProxy(overrides: Partial<Env> = {}): TinyTrackProxy {
	return async function tinytrackProxy(request, context) {
		const cfg = resolveConfig({ ...readEnv(), ...overrides }, request);

		const firstParty = await handleFirstPartyRequest(request, cfg);
		if (firstParty) return firstParty;

		if (!cfg.origin) {
			console.error('[TinyTrack] TINYTRACK_ORIGIN is not set; the proxy has nowhere to forward to.');
			return new Response('Proxy origin not configured', { status: 500 });
		}

		const originResponse = await fetch(buildOriginRequest(request, cfg.origin));

		if (!shouldTrackRequest(request, cfg.prefix) || !isHtmlDocumentResponse(originResponse)) {
			return originResponse;
		}

		await recordPageview(request, cfg, context);

		if (!cfg.inject || !cfg.websiteId) return originResponse;
		if (originResponse.status !== 200) return originResponse;
		if (!isRewritableCharset(originResponse)) return originResponse;
		return injectScript(originResponse, cfg);
	};
}

function buildOriginRequest(request: Request, origin: string): Request {
	const target = new URL(request.url);
	const upstream = new URL(origin);
	target.protocol = upstream.protocol;
	target.host = upstream.host;

	const headers = new Headers(request.headers);
	// Let fetch set Host from the target, and tell the origin which hostname
	// the visitor actually asked for, the way a CDN would.
	if (!headers.has('x-forwarded-host')) headers.set('x-forwarded-host', new URL(request.url).host);
	headers.delete('host');

	return new Request(target, {
		method: request.method,
		headers,
		body: request.body,
		// 3xx belong to the browser, not to the proxy.
		redirect: 'manual',
		...(request.body ? { duplex: 'half' } : {}),
	} as RequestInit);
}
