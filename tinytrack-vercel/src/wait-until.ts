import { RuntimeContext } from './types';

/** How `@vercel/functions` exposes the ambient request context. */
const VERCEL_REQUEST_CONTEXT = Symbol.for('@vercel/request-context');

interface AmbientContext {
	get?(): RuntimeContext | undefined;
}

/**
 * Resolve a `waitUntil`. Next.js middleware passes a `NextFetchEvent` and
 * Vercel Edge Functions a context object; when neither is handed in, Vercel's
 * ambient request context is the last resort. Returns undefined off-platform
 * (e.g. `next dev` in some setups), where the caller must await instead.
 */
export function resolveWaitUntil(context?: RuntimeContext): ((promise: Promise<unknown>) => void) | undefined {
	if (typeof context?.waitUntil === 'function') return (promise) => context.waitUntil!(promise);

	const ambient = (globalThis as Record<symbol, unknown>)[VERCEL_REQUEST_CONTEXT] as AmbientContext | undefined;
	const resolved = typeof ambient?.get === 'function' ? ambient.get() : undefined;
	if (typeof resolved?.waitUntil === 'function') return (promise) => resolved.waitUntil!(promise);

	return undefined;
}
