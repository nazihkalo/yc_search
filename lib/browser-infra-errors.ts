// The browser process itself failed (not the page). These say nothing about the
// company being crawled, so callers must retry them rather than record coverage.
// Kept free of side effects so job/queue code can import it cheaply.
const BROWSER_INFRA_ERRORS = [
  "Browser worker exited",
  "Browser worker could not start",
  "Browser worker pipe closed",
  "Browser worker startup failed",
];

export function isBrowserInfraError(message: string) {
  return BROWSER_INFRA_ERRORS.some((marker) => message.includes(marker));
}
