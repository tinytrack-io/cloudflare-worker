import { Config } from './config';

/** How much of a document to buffer while looking for the injection point. */
const MAX_SCAN_BYTES = 128 * 1024;

const HEAD_END = /<\/head\s*>/i;
const BODY_OPEN = /<body(\s[^>]*)?>/i;
const EXISTING_TRACKER = /<script[^>]+src\s*=\s*["'][^"']*tracker\.js/i;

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

/** The rewriter decodes as UTF-8; other charsets must pass through unrewritten. */
export function isRewritableCharset(response: Response): boolean {
	const contentType = response.headers.get('content-type') || '';
	const match = contentType.match(/charset=([^;]+)/i);
	if (!match) return true;
	const charset = match[1].trim().toLowerCase().replace(/^"|"$/g, '');
	return charset === 'utf-8' || charset === 'utf8';
}

export interface ScriptTagOptions {
	nonce?: string | null;
	/**
	 * `true` (the default) tells tracker.js the initial pageview is already
	 * counted server-side. Set it to `false` when you render the tag without
	 * installing the middleware, or that first view is lost.
	 */
	skipInitial?: boolean;
}

/**
 * The injected tag as a props object, for apps that render it themselves:
 * `<script {...scriptTagProps(cfg)} />`. Middleware cannot rewrite a response
 * body on Vercel, so this is how a Vercel-hosted app gets the client tracker.
 */
export function scriptTagProps(cfg: Config, options: ScriptTagOptions = {}): Record<string, string | boolean> {
	const { nonce = null, skipInitial = true } = options;
	const props: Record<string, string | boolean> = {
		defer: true,
		src: cfg.scriptPath,
		'data-domain': cfg.domain,
		'data-website-id': cfg.websiteId,
		'data-api': cfg.trackPath,
		'data-skip-initial': String(skipInitial),
		// Production pages only reach this code through the deployment's own
		// domain; the flag keeps `next dev`/`vercel dev` working, where
		// tracker.js would otherwise refuse to run on localhost.
		'data-allow-localhost': 'true',
	};
	if (nonce) props.nonce = nonce;
	return props;
}

export function buildScriptTag(cfg: Config, nonce: string | null = null, options: ScriptTagOptions = {}): string {
	const props = scriptTagProps(cfg, { ...options, nonce });
	const attrs = Object.entries(props).map(([key, value]) => (value === true ? key : `${key}="${escapeAttr(String(value))}"`));
	return `<script ${attrs.join(' ')}></script>`;
}

/**
 * Stream-inject the tracker tag into an HTML response.
 *
 * Cloudflare hands the worker `HTMLRewriter`; the Vercel edge runtime has no
 * equivalent, so this buffers only as far as the injection point and streams
 * the rest. Placement matches the worker: before `</head>`, else just inside
 * `<body>`, else at the end of the document. A page that already loads
 * tracker.js above the injection point is left alone.
 */
export function injectScript(response: Response, cfg: Config, options: ScriptTagOptions = {}): Response {
	const body = response.body;
	if (!body) return response;

	const tag = buildScriptTag(cfg, extractScriptNonce(response), options);
	const decoder = new TextDecoder('utf-8');
	const encoder = new TextEncoder();

	let buffer = '';
	// `decided` stops the scan; `appendAtEnd` means the scan gave up and the
	// tag goes after the last chunk.
	let decided = false;
	let appendAtEnd = false;

	const emit = (controller: TransformStreamDefaultController<Uint8Array>, text: string) => {
		if (text) controller.enqueue(encoder.encode(text));
	};

	const insert = (at: number): string => {
		const prefix = buffer.slice(0, at);
		if (EXISTING_TRACKER.test(prefix)) return buffer;
		return prefix + tag + buffer.slice(at);
	};

	const scan = (controller: TransformStreamDefaultController<Uint8Array>, final: boolean) => {
		const headEnd = buffer.match(HEAD_END);
		if (headEnd?.index !== undefined) {
			emit(controller, insert(headEnd.index));
			buffer = '';
			decided = true;
			return;
		}

		const bodyOpen = buffer.match(BODY_OPEN);
		if (bodyOpen?.index !== undefined) {
			emit(controller, insert(bodyOpen.index + bodyOpen[0].length));
			buffer = '';
			decided = true;
			return;
		}

		if (final) {
			emit(controller, EXISTING_TRACKER.test(buffer) ? buffer : buffer + tag);
			buffer = '';
			decided = true;
			return;
		}

		if (buffer.length > MAX_SCAN_BYTES) {
			// No <head> or <body> in the first 128 KiB: stop buffering the page
			// into memory and fall back to appending after the last chunk.
			emit(controller, buffer);
			buffer = '';
			decided = true;
			appendAtEnd = true;
		}
	};

	const transform = new TransformStream<Uint8Array, Uint8Array>({
		transform(chunk, controller) {
			const text = decoder.decode(chunk, { stream: true });
			if (decided) {
				emit(controller, text);
				return;
			}
			buffer += text;
			scan(controller, false);
		},
		flush(controller) {
			buffer += decoder.decode();
			if (decided) {
				emit(controller, appendAtEnd ? buffer + tag : buffer);
				return;
			}
			scan(controller, true);
		},
	});

	const headers = new Headers(response.headers);
	// The body length changes, and fetch already decoded any content-encoding.
	headers.delete('content-length');
	headers.delete('content-encoding');

	return new Response(body.pipeThrough(transform), {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}
