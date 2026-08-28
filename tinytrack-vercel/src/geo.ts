import { GeoInfo } from './types';

/** `x-vercel-ip-city` (and only that header) arrives percent-encoded. */
function decode(value: string | null): string | undefined {
	if (!value) return undefined;
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

function plain(value: string | null): string | undefined {
	return value ? value : undefined;
}

/**
 * Vercel's edge network annotates every request with the visitor's geo. This
 * is the Vercel analogue of `request.cf` on Cloudflare — same fields, read
 * from headers instead. Absent locally and behind a non-Vercel proxy, in which
 * case every field is undefined and events simply carry no geo.
 */
export function readGeo(request: Request): GeoInfo {
	const h = request.headers;
	return {
		country: plain(h.get('x-vercel-ip-country')),
		region: plain(h.get('x-vercel-ip-country-region')),
		city: decode(h.get('x-vercel-ip-city')),
		latitude: plain(h.get('x-vercel-ip-latitude')),
		longitude: plain(h.get('x-vercel-ip-longitude')),
	};
}

/**
 * The visitor's IP. Vercel sets `x-real-ip`; `x-forwarded-for` is the fallback
 * and its first entry is the client (later entries are proxies).
 */
export function readClientIp(request: Request): string | null {
	const real = request.headers.get('x-real-ip');
	if (real) return real.trim();
	const forwarded = request.headers.get('x-forwarded-for');
	if (!forwarded) return null;
	const first = forwarded.split(',')[0].trim();
	return first || null;
}

function normalizeHost(value: string): string {
	return value.split(',')[0].trim().split(':')[0].toLowerCase();
}

/**
 * The hostname the visitor typed. On Vercel `request.url` can carry the
 * deployment URL rather than the production domain, so the forwarded host wins.
 * A bare string (e.g. `headers().get('host')` in a server component) is
 * accepted too.
 */
export function requestHostname(source: Request | string): string {
	if (typeof source === 'string') return normalizeHost(source);
	const forwarded = source.headers.get('x-forwarded-host') || source.headers.get('host');
	if (forwarded) return normalizeHost(forwarded);
	return new URL(source.url).hostname;
}
