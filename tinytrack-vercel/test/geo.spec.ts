import { describe, expect, it } from 'vitest';
import { readClientIp, readGeo, requestHostname } from '../src/geo';
import { SITE, VERCEL_GEO_HEADERS } from './helpers';

function req(headers: Record<string, string> = {}, url = `${SITE}/`): Request {
	return new Request(url, { headers });
}

describe('readGeo', () => {
	it('reads every x-vercel-ip-* header', () => {
		expect(readGeo(req(VERCEL_GEO_HEADERS))).toEqual({
			country: 'DE',
			region: 'Berlin',
			city: 'Berlin',
			latitude: '52.52000',
			longitude: '13.40500',
		});
	});

	it('percent-decodes the city and survives a bad encoding', () => {
		expect(readGeo(req({ 'x-vercel-ip-city': 'S%C3%A3o%20Paulo' })).city).toBe('São Paulo');
		expect(readGeo(req({ 'x-vercel-ip-city': '100%' })).city).toBe('100%');
	});

	it('is all-undefined off-platform', () => {
		expect(readGeo(req())).toEqual({
			country: undefined,
			region: undefined,
			city: undefined,
			latitude: undefined,
			longitude: undefined,
		});
	});
});

describe('readClientIp', () => {
	it('prefers x-real-ip', () => {
		expect(readClientIp(req({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '198.51.100.1' }))).toBe('203.0.113.9');
	});

	it('falls back to the first x-forwarded-for entry', () => {
		expect(readClientIp(req({ 'x-forwarded-for': '198.51.100.1, 10.0.0.1, 10.0.0.2' }))).toBe('198.51.100.1');
	});

	it('returns null when neither header is present', () => {
		expect(readClientIp(req())).toBeNull();
	});
});

describe('requestHostname', () => {
	it('prefers x-forwarded-host over the deployment URL', () => {
		expect(requestHostname(req({ 'x-forwarded-host': 'www.site.example' }, 'https://app-abc123.vercel.app/'))).toBe('www.site.example');
	});

	it('strips a port and lowercases', () => {
		expect(requestHostname(req({ 'x-forwarded-host': 'Site.Example:3000' }))).toBe('site.example');
	});

	it('falls back to the request URL', () => {
		expect(requestHostname(req({}, 'https://site.example/pricing'))).toBe('site.example');
	});

	it('accepts a bare host string', () => {
		expect(requestHostname('Site.Example:3000')).toBe('site.example');
	});
});
