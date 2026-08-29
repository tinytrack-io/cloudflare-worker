import { Config } from './config';
import { debugLog } from './debug';

function escapeAttr(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * Pull the page's script nonce out of its CSP header so the injected tag
 * executes under nonce-based (incl. strict-dynamic) policies. Hash-based
 * script-src cannot cover a dynamic tag and stays a documented caveat.
 */
export function extractScriptNonce(response: Response): string | null {
	const csp = response.headers.get('content-security-policy');
	if (!csp) return null;
	const directives = csp.split(';').map((d) => d.trim());
	const directive =
		directives.find((d) => d === 'script-src' || d.startsWith('script-src ')) ??
		directives.find((d) => d === 'default-src' || d.startsWith('default-src '));
	if (!directive) return null;
	const match = directive.match(/'nonce-([^']+)'/);
	return match ? match[1] : null;
}

/** HTMLRewriter is UTF-8 only; other charsets must pass through unrewritten. */
export function isRewritableCharset(response: Response): boolean {
	const contentType = response.headers.get('content-type') || '';
	const match = contentType.match(/charset=([^;]+)/i);
	if (!match) return true;
	const charset = match[1].trim().toLowerCase().replace(/^"|"$/g, '');
	return charset === 'utf-8' || charset === 'utf8';
}

export function buildScriptTag(cfg: Config, nonce: string | null): string {
	const attrs = [
		'defer',
		`src="${escapeAttr(cfg.scriptPath)}"`,
		`data-domain="${escapeAttr(cfg.domain)}"`,
		`data-website-id="${escapeAttr(cfg.websiteId)}"`,
		`data-api="${escapeAttr(cfg.trackPath)}"`,
		// The server-side proxy already counted this document request.
		'data-skip-initial="true"',
		// Prod pages only reach the worker via zone routes (never localhost);
		// this keeps `wrangler dev` E2E working, where tracker.js would
		// otherwise refuse to run.
		'data-allow-localhost="true"',
	];
	if (nonce) attrs.push(`nonce="${escapeAttr(nonce)}"`);
	return `<script ${attrs.join(' ')}></script>`;
}

export function injectScript(response: Response, cfg: Config): Response {
	const tag = buildScriptTag(cfg, extractScriptNonce(response));

	// Injection happens at </head> via onEndTag — element handlers fire at
	// START tags, so head's children (including an existing manual snippet,
	// which must suppress the double install) stream past before the decision.
	// Body-placed snippets are seen too late to detect; the README covers that.
	let injected = false;
	const once = (write: () => void) => {
		if (!injected) {
			injected = true;
			write();
		}
	};

	return new HTMLRewriter()
		.on('script', {
			element(el) {
				const src = el.getAttribute('src') || '';
				if (src.includes('tracker.js')) {
					if (!injected) debugLog(cfg.debug, 'suppressing script injection: page already has a tracker.js script', { src });
					injected = true;
				}
			},
		})
		.on('head', {
			element(el) {
				el.onEndTag((end) => {
					once(() => end.before(tag, { html: true }));
				});
			},
		})
		.on('body', {
			element(el) {
				once(() => el.prepend(tag, { html: true }));
			},
		})
		.onDocument({
			end(end) {
				once(() => end.append(tag, { html: true }));
			},
		})
		.transform(response);
}
