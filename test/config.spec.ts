import { describe, expect, it } from 'vitest';
import { configFor, testEnv } from './helpers';

describe('server observation configuration', () => {
	it.each([[undefined, true], ['true', true], ['false', false]] as const)(
		'resolves TINYTRACK_SERVER_REQUESTS=%s to %s', (value, expected) => {
			expect(configFor({ ...testEnv, TINYTRACK_SERVER_REQUESTS: value }).serverRequests).toBe(expected);
		}
	);
	it('keeps script injection independent of server observations', () => {
		expect(configFor({ ...testEnv, INJECT_SCRIPT: 'false' })).toMatchObject({ inject: false, serverRequests: true });
		expect(configFor({ ...testEnv, TINYTRACK_SERVER_REQUESTS: 'false' })).toMatchObject({ inject: true, serverRequests: false });
	});
});
