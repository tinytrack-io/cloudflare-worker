import { describe, expect, it } from 'vitest';
import { isHtmlDocumentResponse, shouldTrackRequest } from '../src/request-filter';

const PREFIX = '/_tinytrack';

function req(path: string, init: RequestInit = {}): Request {
	return new Request(`https://site.example${path}`, init);
}

describe('shouldTrackRequest', () => {
	it('tracks a plain document GET', () => {
		expect(shouldTrackRequest(req('/'), PREFIX)).toBe(true);
		expect(shouldTrackRequest(req('/pricing'), PREFIX)).toBe(true);
		expect(shouldTrackRequest(req('/blog/post-1?utm_source=x'), PREFIX)).toBe(true);
	});

	it('skips non-GET methods', () => {
		expect(shouldTrackRequest(req('/', { method: 'POST', body: 'x' }), PREFIX)).toBe(false);
		expect(shouldTrackRequest(req('/', { method: 'HEAD' }), PREFIX)).toBe(false);
	});

	it('skips exact static metadata paths', () => {
		for (const path of ['/favicon.ico', '/robots.txt', '/sitemap.xml']) {
			expect(shouldTrackRequest(req(path), PREFIX)).toBe(false);
		}
	});

	it('skips every static extension', () => {
		const extensions = [
			'css', 'js', 'mjs', 'map', 'gif', 'jpg', 'jpeg', 'png', 'webp', 'avif', 'svg', 'ico',
			'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp4', 'webm', 'mov', 'mp3', 'wav', 'ogg', 'pdf',
			'zip', 'gz', 'br', 'rar', '7z', 'tar', 'json', 'xml', 'txt', 'webmanifest', 'wasm',
		];
		for (const ext of extensions) {
			expect(shouldTrackRequest(req(`/assets/file.${ext}`), PREFIX), ext).toBe(false);
			expect(shouldTrackRequest(req(`/ASSETS/FILE.${ext.toUpperCase()}`), PREFIX), ext).toBe(false);
		}
	});

	it('skips API-ish prefixes, Vercel internals, and SvelteKit data requests', () => {
		for (const path of ['/api/track', '/_next/data/x', '/_app/immutable/x', '/_vercel/insights/view', '/.well-known/x']) {
			expect(shouldTrackRequest(req(path), PREFIX), path).toBe(false);
		}
		expect(shouldTrackRequest(req('/blog/__data.json'), PREFIX)).toBe(false);
	});

	it('skips its own first-party prefix', () => {
		expect(shouldTrackRequest(req('/_tinytrack'), PREFIX)).toBe(false);
		expect(shouldTrackRequest(req('/_tinytrack/track'), PREFIX)).toBe(false);
	});

	it('skips Next.js RSC and data navigations, which are not documents', () => {
		expect(shouldTrackRequest(req('/pricing', { headers: { rsc: '1' } }), PREFIX)).toBe(false);
		expect(shouldTrackRequest(req('/pricing', { headers: { 'next-router-prefetch': '1' } }), PREFIX)).toBe(false);
		expect(shouldTrackRequest(req('/pricing', { headers: { 'next-router-state-tree': '%5B%22%22%5D' } }), PREFIX)).toBe(false);
		expect(shouldTrackRequest(req('/pricing', { headers: { 'x-nextjs-data': '1' } }), PREFIX)).toBe(false);
	});

	it('honors sec-fetch-dest when present, tracks when absent', () => {
		expect(shouldTrackRequest(req('/', { headers: { 'sec-fetch-dest': 'document' } }), PREFIX)).toBe(true);
		expect(shouldTrackRequest(req('/', { headers: { 'sec-fetch-dest': 'empty' } }), PREFIX)).toBe(false);
		expect(shouldTrackRequest(req('/', { headers: { 'sec-fetch-dest': 'image' } }), PREFIX)).toBe(false);
	});

	it('skips prefetch requests', () => {
		expect(shouldTrackRequest(req('/', { headers: { 'sec-purpose': 'prefetch' } }), PREFIX)).toBe(false);
		expect(shouldTrackRequest(req('/', { headers: { 'sec-purpose': 'prefetch;prerender' } }), PREFIX)).toBe(false);
		expect(shouldTrackRequest(req('/', { headers: { purpose: 'prefetch' } }), PREFIX)).toBe(false);
	});
});

describe('isHtmlDocumentResponse', () => {
	it('accepts text/html with and without charset', () => {
		expect(isHtmlDocumentResponse(new Response('x', { headers: { 'content-type': 'text/html' } }))).toBe(true);
		expect(isHtmlDocumentResponse(new Response('x', { headers: { 'content-type': 'text/html; charset=utf-8' } }))).toBe(true);
	});

	it('rejects non-HTML content types and missing content type', () => {
		expect(isHtmlDocumentResponse(new Response('{}', { headers: { 'content-type': 'application/json' } }))).toBe(false);
		expect(isHtmlDocumentResponse(new Response('x', { headers: { 'content-type': 'text/plain' } }))).toBe(false);
		expect(isHtmlDocumentResponse(new Response(null, { status: 304 }))).toBe(false);
	});

	it('rejects attachment downloads', () => {
		const response = new Response('x', {
			headers: { 'content-type': 'text/html', 'content-disposition': 'attachment; filename="export.html"' },
		});
		expect(isHtmlDocumentResponse(response)).toBe(false);
	});
});
