import { CfGeo } from './types';

const SKIP_PATHS = new Set(['/favicon.ico', '/robots.txt', '/sitemap.xml']);

const STATIC_EXTENSION_PATTERN =
	/\.(?:css|js|mjs|cjs|map|gif|jpe?g|png|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|ogg|pdf|zip|gz|br|rar|7z|tar|json|xml|txt|webmanifest|wasm)$/i;

const SKIP_PREFIXES = ['/api', '/_next', '/_app', '/.well-known', '/cdn-cgi'];

export function shouldTrackRequest(request: Request, prefix: string): boolean {
	if (request.method !== 'GET') return false;
	if ((request.cf as CfGeo | undefined)?.staticResource === true) return false;

	const url = new URL(request.url);
	const pathname = url.pathname.toLowerCase();
	if (SKIP_PATHS.has(pathname)) return false;
	if (STATIC_EXTENSION_PATTERN.test(pathname)) return false;
	if (SKIP_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + '/'))) return false;
	if (pathname.includes('__data.json')) return false;
	if (pathname === prefix || pathname.startsWith(prefix + '/')) return false;

	// Framework data requests and speculative loads are not page visits.
	if (request.headers.get('rsc') === '1' || url.searchParams.has('_rsc')) return false;
	if (request.headers.has('next-router-prefetch') || request.headers.has('next-router-segment-prefetch')) return false;
	if (request.headers.has('x-middleware-prefetch') || request.headers.has('x-nextjs-data')) return false;
	if (request.headers.has('next-router-state-tree') || request.headers.has('next-action')) return false;
	const purpose = [request.headers.get('sec-purpose'), request.headers.get('purpose')].join(' ');
	if (/prefetch|prerender/i.test(purpose)) return false;

	// Crawlers may omit Fetch Metadata. Accept does not affect collection.
	const dest = request.headers.get('sec-fetch-dest');
	return dest === null || dest === 'document';
}

export function isHtmlDocumentResponse(response: Response): boolean {
	const contentType = (response.headers.get('content-type') || '').toLowerCase();
	if (!contentType.startsWith('text/html')) return false;
	const disposition = response.headers.get('content-disposition') || '';
	return !/attachment/i.test(disposition);
}
