export interface Env {
	/** TinyTrack website id (Settings → Tracking). Required for tracking; without it the worker is a pure proxy. */
	TINYTRACK_WEBSITE_ID?: string;
	/** Site domain reported to TinyTrack. Default: request hostname minus a leading "www.". */
	TINYTRACK_DOMAIN?: string;
	/** "false" disables server_request observations for crawler/AI analytics. Default: "true". */
	TINYTRACK_SERVER_REQUESTS?: string;
	/** "false" disables HTMLRewriter script injection. Default: "true". */
	INJECT_SCRIPT?: string;
	/** First-party path prefix the worker serves itself. Default: "/_tinytrack". */
	TINYTRACK_PATH_PREFIX?: string;
	/** "true" enables step-by-step debug logging to the worker console. Default: "false". */
	TINYTRACK_DEBUG?: string;
}

/** The subset of request.cf this worker reads. Absent in tests, mocked in wrangler dev. */
export interface CfGeo {
	country?: string;
	region?: string;
	city?: string;
	latitude?: string;
	longitude?: string;
	staticResource?: boolean;
}
