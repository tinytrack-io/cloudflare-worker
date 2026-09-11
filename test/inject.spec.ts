import { describe, expect, it } from 'vitest';
import { injectScript, isRewritableCharset, extractScriptNonce } from '../src/inject';
import { configFor } from './helpers';

const cfg = configFor();

function htmlResponse(body: string, headers: Record<string, string> = {}): Response {
	return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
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
		expect(out).not.toContain('data-skip-initial');
		expect(out).toContain('data-allow-localhost="true"');
	});

	it('prepends to <body> when there is no <head>', async () => {
		const out = await inject('<html><body><p>hi</p></body></html>');
		const bodyAt = out.indexOf('<body>');
		const tagAt = out.indexOf('<script defer');
		expect(tagAt).toBeGreaterThan(bodyAt);
		expect(tagAt).toBeLessThan(out.indexOf('<p>hi</p>'));
	});

	it('appends at document end for tag-less fragments', async () => {
		const out = await inject('<p>bare fragment</p>');
		expect(out.indexOf('<script defer')).toBeGreaterThan(out.indexOf('</p>'));
	});

	it('injects exactly once when head and body both exist', async () => {
		const out = await inject('<html><head></head><body></body></html>');
		expect(out.match(/src="\/_tinytrack\/tracker.js"/g)?.length).toBe(1);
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
		const noNonce = await inject('<html><head></head></html>', {
			'content-security-policy': "script-src 'self'",
		});
		expect(noNonce).not.toContain('nonce=');

		const malformed = await inject('<html><head></head></html>', {
			'content-security-policy': 'nonsense;;;',
		});
		expect(malformed).not.toContain('nonce=');
	});

	it('HTML-escapes attribute values', async () => {
		const evil = configFor({
			TINYTRACK_WEBSITE_ID: 'wid"><script>alert(1)</script>',
			TINYTRACK_DOMAIN: 'site.example',
		});
		const out = await injectScript(htmlResponse('<html><head></head></html>'), evil).text();
		expect(out).not.toContain('"><script>alert(1)');
		expect(out).toContain('wid&quot;');
		expect(out).toContain('&lt;script>alert(1)');
	});
});

describe('extractScriptNonce', () => {
	it('falls back to default-src', () => {
		const response = new Response('x', {
			headers: { 'content-security-policy': "default-src 'self' 'nonce-xyz'" },
		});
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
