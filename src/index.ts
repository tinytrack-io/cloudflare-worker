import { TinyTrackWorker } from './worker';

/**
 * Default export: a complete Worker. The two-line consumer is
 *
 *   import worker from '@tinytrack/cloudflare-worker';
 *   export default worker;
 *
 * All behavior is configured through env vars (see Env).
 */
export default TinyTrackWorker;

export { TinyTrackWorker } from './worker';
export { resolveConfig } from './config';
export type { Config } from './config';
export { shouldTrackRequest, isHtmlDocumentResponse } from './request-filter';
export { trackPageview } from './pageview';
export { injectScript, buildScriptTag, extractScriptNonce, isRewritableCharset } from './inject';
export { forwardBeacon } from './beacon';
export { serveTrackerAsset } from './tracker-asset';
export type { Env, CfGeo } from './types';
