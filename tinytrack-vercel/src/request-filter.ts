const SKIP_PATHS = new Set(['/favicon.ico', '/robots.txt', '/sitemap.xml']);

const STATIC_EXTENSION_PATTERN =
	/\.(?:css|js|mjs|map|gif|jpe?g|png|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|ogg|pdf|zip|gz|br|rar|7z|tar|json|xml|txt|webmanifest|wasm)$/i;

const SKIP_PREFIXES = ['/api/', '/_next/', '/_app/', '/_vercel/', '/.well-known/'];

/**
 * Data requests that are not documents. `sec-fetch-dest` already covers modern
 * browsers, but the App Router's RSC navigations and the Pages Router's
 * `__NEXT_DATA__` fetches are worth naming explicitly: a stray one counted as
 * a pageview doubles every client-side navigation.
 */
const DATA_REQUEST_HEADERS = ['rsc', 'next-router-prefetch', 'next-router-state-tree', 'x-nextjs-data'];

export function shouldTrackRequest(request: Request, prefix: string): boolean {
	if (request.method !== 'GET') return false;

	const pathname = new URL(request.url).pathname.toLowerCase();
	if (SKIP_PATHS.has(pathname)) return false;
	if (STATIC_EXTENSION_PATTERN.test(pathname)) return false;
	if (SKIP_PREFIXES.some((p) => pathname.startsWith(p))) return false;
	if (pathname.includes('__data.json')) return false;
	if (pathname === prefix || pathname.startsWith(prefix + '/')) return false;

	if (DATA_REQUEST_HEADERS.some((h) => request.headers.get(h) !== null)) return false;

	// Sec-Fetch-Dest is authoritative when present (old Safari omits it).
	const dest = request.headers.get('sec-fetch-dest');
	if (dest !== null && dest !== 'document') return false;

	const purpose = request.headers.get('sec-purpose') ?? request.headers.get('purpose') ?? '';
	if (/prefetch/i.test(purpose)) return false;

	return true;
}

export function isHtmlDocumentResponse(response: Response): boolean {
	const contentType = (response.headers.get('content-type') || '').toLowerCase();
	if (!contentType.startsWith('text/html')) return false;
	const disposition = response.headers.get('content-disposition') || '';
	return !/attachment/i.test(disposition);
}
