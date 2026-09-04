import { isbot } from 'isbot';
import { CfGeo } from './types';

export interface BotDetection {
	/** True when any signal classifies the request as automated. */
	bot: boolean;
	/** True when Cloudflare vouches for the bot (Googlebot, Bingbot, …), not just a UA match. */
	verified: boolean;
	/** Cloudflare's verified bot category (e.g. "Search Engine Crawler"), '' when unknown. */
	category: string;
}

const HUMAN: BotDetection = { bot: false, verified: false, category: '' };

/**
 * Classify a request as bot or human by combining, strongest signal first:
 * 1. Cloudflare verified-bot data (cf.verifiedBotCategory on all plans,
 *    cf.botManagement.verifiedBot with the Bot Management add-on).
 * 2. cf.botManagement.score — 1..29 means likely automated. 0 means the
 *    plan doesn't compute scores, so it never marks a request human.
 * 3. The isbot UA denylist, which also treats a missing User-Agent as a bot.
 */
export function detectBot(request: Request): BotDetection {
	const cf = request.cf as CfGeo | undefined;
	const category = cf?.verifiedBotCategory || '';

	if (cf?.botManagement?.verifiedBot === true || category !== '') {
		return { bot: true, verified: true, category };
	}

	const score = cf?.botManagement?.score ?? 0;
	if (score >= 1 && score < 30) {
		return { bot: true, verified: false, category: '' };
	}

	const userAgent = request.headers.get('user-agent') || '';
	if (userAgent === '' || isbot(userAgent)) {
		return { bot: true, verified: false, category: '' };
	}

	return HUMAN;
}
