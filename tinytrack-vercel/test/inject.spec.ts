import { describe, expect, it } from 'vitest';
import { buildScriptTag, extractScriptNonce, injectScript, isRewritableCharset, scriptTagProps } from '../src/inject';
import { configFor } from './helpers';

const cfg = configFor();

function htmlResponse(body: string, headers: Record<string, string> = {}): Response {
	return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
}

/** A response whose body arrives in exactly these chunks. */
function chunkedResponse(chunks: Array<string | Uint8Array>, headers: Record<string, string> = {}): Response {
	const encoder = new TextEncoder();
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
			controller.close();
		},
	});
	return new Response(stream, { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
}

async function inject(body: string, headers: Record<string, string> = {}): Promise<string> {
	return injectScript(htmlResponse(body, headers), cfg).text();
}

describe('injectScript', () => {
	it('appends the tag at the end of <head> with all attributes', async () => {
		const out = await inject('<html><head><title>t</title></head><body><p>hi</p></body></html>');
		const headEnd = out.indexOf('</head>');
		const tagAt = out.indexOf('<script defer src="/_tinytrack/tracker.js"');
		expect(tagAt).toBeGreaterThan(-1);
		expect(tagAt).toBeLessThan(headEnd);
		expect(out).toContain('data-domain="site.example"');
		expect(out).toContain('data-website-id="wid_test"');
		expect(out).toContain('data-api="/_tinytrack/track"');
		expect(out).toContain('data-skip-initial="true"');
		expect(out).toContain('data-allow-localhost="true"');
	});

	it('prepends to <body> when there is no <head>', async () => {
		const out = await inject('<html><body><p>hi</p></body></html>');
		const bodyAt = out.indexOf('<body>');
		const tagAt = out.indexOf('<script defer');
		expect(tagAt).toBeGreaterThan(bodyAt);
		expect(tagAt).toBeLessThan(out.indexOf('<p>hi</p>'));
	});

	it('injects after a <body> with attributes, not inside the tag', async () => {
		const out = await inject('<html><body class="dark" data-x="1"><p>hi</p></body></html>');
		expect(out).toContain('<body class="dark" data-x="1"><script defer');
	});

	it('appends at document end for tag-less fragments', async () => {
		const out = await inject('<p>bare fragment</p>');
		expect(out.indexOf('<script defer')).toBeGreaterThan(out.indexOf('</p>'));
	});

	it('injects exactly once when head and body both exist', async () => {
		const out = await inject('<html><head></head><body></body></html>');
		expect(out.match(/data-skip-initial/g)?.length).toBe(1);
	});

	it('matches an uppercase </HEAD>', async () => {
		const out = await inject('<HTML><HEAD><TITLE>t</TITLE></HEAD><BODY></BODY></HTML>');
		expect(out.indexOf('<script defer')).toBeLessThan(out.indexOf('</HEAD>'));
	});

	it('skips injection when a tracker.js snippet is already present in head', async () => {
		const out = await inject(
			'<html><head><script defer data-domain="site.example" src="https://tinytrack.io/tracker.js"></script></head><body></body></html>'
		);
		expect(out).not.toContain('/_tinytrack/tracker.js');
		expect(out).not.toContain('data-skip-initial');
	});

	it('reuses the page CSP script nonce', async () => {
		const out = await inject('<html><head></head><body></body></html>', {
			'content-security-policy': "default-src 'self'; script-src 'self' 'nonce-abc123' 'strict-dynamic'",
		});
		expect(out).toContain('nonce="abc123"');
	});

	it('adds no nonce when the CSP has none or is malformed', async () => {
		const noNonce = await inject('<html><head></head></html>', { 'content-security-policy': "script-src 'self'" });
		expect(noNonce).not.toContain('nonce=');

		const malformed = await inject('<html><head></head></html>', { 'content-security-policy': 'nonsense;;;' });
		expect(malformed).not.toContain('nonce=');
	});

	it('HTML-escapes attribute values', async () => {
		const evil = configFor({ TINYTRACK_WEBSITE_ID: 'wid"><script>alert(1)</script>', TINYTRACK_DOMAIN: 'site.example' });
		const out = await injectScript(htmlResponse('<html><head></head></html>'), evil).text();
		expect(out).not.toContain('"><script>alert(1)');
		expect(out).toContain('wid&quot;');
		expect(out).toContain('&lt;script>alert(1)');
	});

	it('drops content-length and keeps status and other headers', async () => {
		const source = new Response('<html><head></head><body></body></html>', {
			status: 200,
			headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': '39', 'x-frame-options': 'DENY' },
		});
		const out = injectScript(source, cfg);
		expect(out.headers.get('content-length')).toBeNull();
		expect(out.headers.get('x-frame-options')).toBe('DENY');
		expect(out.headers.get('content-type')).toBe('text/html; charset=utf-8');
		expect(out.status).toBe(200);
	});

	it('passes a bodyless response through untouched', () => {
		const source = new Response(null, { status: 204 });
		expect(injectScript(source, cfg)).toBe(source);
	});
});

describe('injectScript streaming', () => {
	it('finds </head> split across chunk boundaries', async () => {
		const out = await injectScript(chunkedResponse(['<html><head><title>t</ti', 'tle></he', 'ad><body>hi</body></html>']), cfg).text();
		expect(out.match(/data-skip-initial/g)?.length).toBe(1);
		expect(out.indexOf('<script defer')).toBeLessThan(out.indexOf('</head>'));
		expect(out).toContain('<title>t</title>');
	});

	it('detects an existing tracker split across chunks', async () => {
		const out = await injectScript(
			chunkedResponse(['<html><head><script src="https://tinytrack.io/track', 'er.js"></script></head><body></body></html>']),
			cfg
		).text();
		expect(out).not.toContain('/_tinytrack/tracker.js');
	});

	it('does not corrupt multi-byte characters split across chunks', async () => {
		const encoded = new TextEncoder().encode('<html><head></head><body>café — naïve</body></html>');
		const chunks: Uint8Array[] = [];
		for (let i = 0; i < encoded.length; i += 7) chunks.push(encoded.slice(i, i + 7));
		const out = await injectScript(chunkedResponse(chunks), cfg).text();
		expect(out).toContain('café — naïve');
		expect(out.match(/data-skip-initial/g)?.length).toBe(1);
	});

	it('streams the tail without buffering the whole document', async () => {
		const tail = 'x'.repeat(500_000);
		const out = await injectScript(chunkedResponse(['<html><head></head><body>', tail, '</body></html>']), cfg).text();
		expect(out.length).toBeGreaterThan(500_000);
		expect(out.match(/data-skip-initial/g)?.length).toBe(1);
	});

	it('falls back to appending when no head or body appears within the scan window', async () => {
		const filler = '<p>x</p>'.repeat(20_000); // > 128 KiB, no <head>/<body>
		const out = await injectScript(chunkedResponse([filler, filler]), cfg).text();
		expect(out.match(/data-skip-initial/g)?.length).toBe(1);
		expect(out.endsWith('</script>')).toBe(true);
	});
});

describe('scriptTagProps', () => {
	it('spreads into JSX with the tracker defaults', () => {
		expect(scriptTagProps(cfg)).toEqual({
			defer: true,
			src: '/_tinytrack/tracker.js',
			'data-domain': 'site.example',
			'data-website-id': 'wid_test',
			'data-api': '/_tinytrack/track',
			'data-skip-initial': 'true',
			'data-allow-localhost': 'true',
		});
	});

	it('can keep the initial pageview for installs without the middleware', () => {
		expect(scriptTagProps(cfg, { skipInitial: false })['data-skip-initial']).toBe('false');
	});

	it('carries a nonce when one is supplied', () => {
		expect(scriptTagProps(cfg, { nonce: 'abc' }).nonce).toBe('abc');
		expect('nonce' in scriptTagProps(cfg, { nonce: null })).toBe(false);
	});
});

describe('buildScriptTag', () => {
	it('renders boolean attributes bare', () => {
		expect(buildScriptTag(cfg)).toContain('<script defer src=');
	});
});

describe('extractScriptNonce', () => {
	it('falls back to default-src', () => {
		const response = new Response('x', { headers: { 'content-security-policy': "default-src 'self' 'nonce-xyz'" } });
		expect(extractScriptNonce(response)).toBe('xyz');
	});

	it('returns null without a CSP header', () => {
		expect(extractScriptNonce(new Response('x'))).toBeNull();
	});
});

describe('isRewritableCharset', () => {
	it('accepts utf-8, quoted utf-8, and missing charset', () => {
		expect(isRewritableCharset(htmlResponse('x'))).toBe(true);
		expect(isRewritableCharset(new Response('x', { headers: { 'content-type': 'text/html' } }))).toBe(true);
		expect(isRewritableCharset(new Response('x', { headers: { 'content-type': 'text/html; charset="UTF-8"' } }))).toBe(true);
	});

	it('rejects non-UTF-8 charsets', () => {
		expect(isRewritableCharset(new Response('x', { headers: { 'content-type': 'text/html; charset=shift_jis' } }))).toBe(false);
		expect(isRewritableCharset(new Response('x', { headers: { 'content-type': 'text/html; charset=iso-8859-1' } }))).toBe(false);
	});
});
