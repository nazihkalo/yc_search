import assert from "node:assert/strict";
import test from "node:test";

import { isBrowserInfraError } from "../lib/browser-infra-errors";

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
