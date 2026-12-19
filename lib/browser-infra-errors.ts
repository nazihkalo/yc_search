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

// The model provider refused or could not be reached: out of credits or rate
// limited (429), a rejected key (401/403), a provider-side error (5xx), or no
// connection. The OpenAI SDK has already retried these, and they say nothing
// about the company. A response the validator could not use is not included:
// that can be specific to the company's evidence, so it still counts.
const VALIDATOR_OUTAGE = /Vendor evidence validation failed: (?:(?:401|403|429|5\d\d)\b|Connection error|Request timed out)/;

export function isValidatorOutageError(message: string) {
  return VALIDATOR_OUTAGE.test(message);
}

// Failures that hand the job's attempt back instead of counting against it.
export function isInfraError(message: string) {
  return isBrowserInfraError(message) || isValidatorOutageError(message);
}
