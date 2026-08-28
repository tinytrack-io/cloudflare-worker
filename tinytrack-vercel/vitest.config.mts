import { defineConfig } from 'vitest/config';

// Node 18+ ships the same web primitives the Vercel edge runtime exposes
// (fetch, Request/Response, TransformStream, TextDecoder), so the suite runs
// against real globals without a runtime shim.
export default defineConfig({
	test: {
		environment: 'node',
		include: ['test/**/*.spec.ts'],
	},
});
