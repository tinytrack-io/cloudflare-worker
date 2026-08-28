import { Config, readEnv, resolveConfig } from './config';
import { handleFirstPartyRequest } from './endpoints';
import { trackPageview } from './pageview';
import { shouldTrackRequest } from './request-filter';
import { Env, RuntimeContext } from './types';
import { resolveWaitUntil } from './wait-until';

export type TinyTrackMiddleware = (request: Request, context?: RuntimeContext) => Promise<Response | undefined>;

/**
 * Vercel Edge Middleware for a Vercel-hosted site.
 *
 * It serves the first-party endpoints (`/_tinytrack/tracker.js`,
 * `/_tinytrack/track`) and counts one server-side page_view per document
 * request, then returns `undefined` so the request continues to your app —
 * which both Next.js middleware and framework-agnostic Vercel middleware read
 * as "carry on".
 *
 * Middleware runs *before* the response exists and cannot rewrite a body, so
 * unlike the Cloudflare worker it does not inject the tracker tag: render it
 * with `scriptTagProps()`. Use `createTinyTrackProxy` instead when Vercel sits
 * in front of an external origin and you want injection too.
 */
export function createTinyTrackMiddleware(overrides: Partial<Env> = {}): TinyTrackMiddleware {
	return async function tinytrackMiddleware(request, context) {
		const cfg = resolveConfig({ ...readEnv(), ...overrides }, request);

		const firstParty = await handleFirstPartyRequest(request, cfg);
		if (firstParty) return firstParty;

		await recordPageview(request, cfg, context);
		return undefined;
	};
}

/**
 * Count a document request, off the response path. Exported for apps that
 * already have their own middleware and only want the pageview half.
 */
export async function recordPageview(request: Request, cfg: Config, context?: RuntimeContext): Promise<void> {
	if (!cfg.websiteId) return;
	if (!shouldTrackRequest(request, cfg.prefix)) return;

	const pending = trackPageview(request, cfg).catch((error) => {
		console.error('[TinyTrack] pageview tracking failed:', error);
	});

	const waitUntil = resolveWaitUntil(context);
	// Without a waitUntil the runtime may kill the isolate at response time, so
	// awaiting is the only way the event survives. The 5s timeout bounds it.
	if (waitUntil) waitUntil(pending);
	else await pending;
}
