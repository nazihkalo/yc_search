import assert from "node:assert/strict";
import test from "node:test";

import { isBrowserInfraError, isInfraError, isValidatorOutageError } from "../lib/browser-infra-errors";

test("browser runtime failures are infrastructure errors", () => {
  for (const message of [
    "Browser worker exited (code 1): RuntimeError: can't start new thread",
    "No usable disclosure content: https://acme.com/trust: Browser worker exited (SIGKILL)",
    "Browser worker could not start; check Python/Playwright installation",
    "Browser worker pipe closed",
    "Browser worker startup failed",
  ]) assert.equal(isBrowserInfraError(message), true, message);
});

test("site-level failures still count against the job", () => {
  for (const message of [
    "Publisher HTTP 404",
    "Browser navigation failed: TimeoutError",
    "No usable disclosure content: Hostname did not resolve",
    "Vendor company crawl exceeded 180000ms",
  ]) assert.equal(isBrowserInfraError(message), false, message);
});

test("an unavailable model provider is an infrastructure error", () => {
  for (const message of [
    "Vendor evidence validation failed: 429 You have no credits remaining. Add credits to continue using the API.",
    "Vendor evidence validation failed: 429 Rate limit reached for gpt-6-luna",
    "Vendor evidence validation failed: 401 Incorrect API key provided: [redacted]",
    "Vendor evidence validation failed: 503 Service Unavailable",
    "Vendor evidence validation failed: Connection error.",
    "Vendor evidence validation failed: Request timed out.",
  ]) {
    assert.equal(isValidatorOutageError(message), true, message);
    assert.equal(isInfraError(message), true, message);
  }
});

test("validator and publisher failures specific to a company still count", () => {
  for (const message of [
    "Vendor evidence validation failed: Vendor validator returned an invalid response",
    "Vendor evidence validation failed: 400 Unsupported value: 'temperature'",
    "No usable disclosure content: Publisher rate limited; retry after 30s",
    "No usable disclosure content: HTTP 429",
    "Vendor company crawl exceeded 180000ms",
  ]) assert.equal(isInfraError(message), false, message);
});
