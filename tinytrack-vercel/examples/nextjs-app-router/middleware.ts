import { createTinyTrackMiddleware } from '@tinytrack/vercel';

export const middleware = createTinyTrackMiddleware();

// Everything except Next's build output. Do not exclude paths with file
// extensions: the middleware serves /_tinytrack/tracker.js itself.
export const config = {
	matcher: ['/((?!_next/static|_next/image).*)'],
};
