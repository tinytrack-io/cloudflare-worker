export interface Env {
	/** TinyTrack website id (Settings → Tracking). Required for tracking; without it the worker is a pure proxy. */
	TINYTRACK_WEBSITE_ID?: string;
	/** Site domain reported to TinyTrack. Default: request hostname minus a leading "www.". */
	TINYTRACK_DOMAIN?: string;
	/** "false" disables HTMLRewriter script injection (server-side pageviews only). Default: "true". */
	INJECT_SCRIPT?: string;
	/** First-party path prefix the worker serves itself. Default: "/_tinytrack". */
	TINYTRACK_PATH_PREFIX?: string;
	/** "true" enables step-by-step debug logging to the worker console. Default: "false". */
	TINYTRACK_DEBUG?: string;
	/** "false" skips tracking (and script injection) for detected bots. Default: "true" — bots are tracked and labeled. */
	TINYTRACK_TRACK_BOTS?: string;
}

/** The subset of request.cf this worker reads. Absent in tests, mocked in wrangler dev. */
export interface CfGeo {
	country?: string;
	region?: string;
	city?: string;
	latitude?: string;
	longitude?: string;
	staticResource?: boolean;
	/** Set by Cloudflare for verified crawlers (all plans), e.g. "Search Engine Crawler". */
	verifiedBotCategory?: string;
	/** Present only with the Bot Management add-on. */
	botManagement?: {
		verifiedBot?: boolean;
		/** 1..29 = likely automated, 30..99 = likely human, 0 = not computed. */
		score?: number;
	};
}
