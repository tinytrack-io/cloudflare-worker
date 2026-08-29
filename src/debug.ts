/** No-op unless the TINYTRACK_DEBUG env var is "true". */
export function debugLog(enabled: boolean, step: string, ...details: unknown[]): void {
	if (!enabled) return;
	console.log(`[TinyTrack:debug] ${step}`, ...details);
}
