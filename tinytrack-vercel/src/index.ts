/**
 * TinyTrack for Vercel.
 *
 * Two entry points, matching the two shapes a Vercel deployment takes:
 *
 *   // middleware.ts — a Vercel-hosted app
 *   import { createTinyTrackMiddleware } from '@tinytrack/vercel';
 *   export const middleware = createTinyTrackMiddleware();
 *
 *   // api/proxy.ts — Vercel in front of an external origin
 *   import { createTinyTrackProxy } from '@tinytrack/vercel';
 *   export default createTinyTrackProxy();
 *
 * Everything is configured through environment variables (see Env).
 */
export { createTinyTrackMiddleware, recordPageview } from './middleware';
export type { TinyTrackMiddleware } from './middleware';
export { createTinyTrackProxy } from './proxy';
export type { TinyTrackProxy } from './proxy';
export { readEnv, resolveConfig } from './config';
export type { Config } from './config';
export { shouldTrackRequest, isHtmlDocumentResponse } from './request-filter';
export { trackPageview } from './pageview';
export { buildScriptTag, scriptTagProps, injectScript, extractScriptNonce, isRewritableCharset } from './inject';
export type { ScriptTagOptions } from './inject';
export { forwardBeacon } from './beacon';
export { serveTrackerAsset, resetTrackerCache } from './tracker-asset';
export { handleFirstPartyRequest } from './endpoints';
export { readGeo, readClientIp, requestHostname } from './geo';
export type { Env, GeoInfo, RuntimeContext } from './types';
