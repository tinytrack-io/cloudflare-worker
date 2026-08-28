import { describe, expect, it } from 'vitest';
import { readEnv, resolveConfig } from '../src/config';
import { SITE, testEnv } from './helpers';

describe('resolveConfig', () => {
	it('derives the domain from the forwarded host minus www', () => {
		const cfg = resolveConfig({ TINYTRACK_WEBSITE_ID: 'wid' }, new Request('https://app.vercel.app/', {
			headers: { 'x-forwarded-host': 'www.site.example' },
		}));
		expect(cfg.domain).toBe('site.example');
	});

	it('lets TINYTRACK_DOMAIN win, for routes spanning subdomains', () => {
		const cfg = resolveConfig({ ...testEnv, TINYTRACK_DOMAIN: 'site.example' }, new Request('https://blog.site.example/'));
		expect(cfg.domain).toBe('site.example');
	});

	it('normalizes the path prefix', () => {
		const cases: Array<[string | undefined, string]> = [
			[undefined, '/_tinytrack'],
			['', '/_tinytrack'],
			['   ', '/_tinytrack'],
			['stats', '/stats'],
			['/Stats/', '/stats'],
			['/stats///', '/stats'],
		];
		for (const [input, expected] of cases) {
			const cfg = resolveConfig({ TINYTRACK_PATH_PREFIX: input }, new Request(`${SITE}/`));
			expect(cfg.prefix, String(input)).toBe(expected);
			expect(cfg.scriptPath).toBe(`${expected}/tracker.js`);
			expect(cfg.trackPath).toBe(`${expected}/track`);
		}
	});

	it('treats only the literal "false" as disabling injection', () => {
		expect(resolveConfig({ INJECT_SCRIPT: 'false' }, new Request(`${SITE}/`)).inject).toBe(false);
		expect(resolveConfig({ INJECT_SCRIPT: 'true' }, new Request(`${SITE}/`)).inject).toBe(true);
		expect(resolveConfig({}, new Request(`${SITE}/`)).inject).toBe(true);
	});

	it('accepts a bare host string, for rendering the tag server-side', () => {
		expect(resolveConfig({ TINYTRACK_WEBSITE_ID: 'wid' }, 'www.site.example:3000').domain).toBe('site.example');
	});

	it('leaves the domain empty when there is no source and no TINYTRACK_DOMAIN', () => {
		expect(resolveConfig({ TINYTRACK_WEBSITE_ID: 'wid' }).domain).toBe('');
		expect(resolveConfig({ TINYTRACK_DOMAIN: 'site.example' }).domain).toBe('site.example');
	});

	it('strips a trailing slash from the proxy origin', () => {
		expect(resolveConfig({ TINYTRACK_ORIGIN: 'https://origin.example/' }, new Request(`${SITE}/`)).origin).toBe('https://origin.example');
		expect(resolveConfig({}, new Request(`${SITE}/`)).origin).toBe('');
	});
});

describe('readEnv', () => {
	it('falls back to NEXT_PUBLIC_* so one value serves middleware and markup', () => {
		expect(readEnv({ NEXT_PUBLIC_TINYTRACK_WEBSITE_ID: 'wid_public' }).TINYTRACK_WEBSITE_ID).toBe('wid_public');
		expect(readEnv({ TINYTRACK_WEBSITE_ID: 'wid_server', NEXT_PUBLIC_TINYTRACK_WEBSITE_ID: 'wid_public' }).TINYTRACK_WEBSITE_ID).toBe(
			'wid_server'
		);
	});

	it('returns undefined for unset values', () => {
		expect(readEnv({}).TINYTRACK_WEBSITE_ID).toBeUndefined();
	});
});
