import assert from "node:assert/strict";
import { checkServerHealth } from "../utils/serverHealth.ts";

const healthUrl = "https://recovery-manager.replit.app/api/healthz";

const healthy = await checkServerHealth("recovery-manager.replit.app", async (url) => {
  assert.equal(url, healthUrl);
  return { ok: true };
});
assert.equal(healthy, true, "a successful health response should report the server on");

const failed = await checkServerHealth("recovery-manager.replit.app", async (url) => {
  assert.equal(url, healthUrl);
  return { ok: false };
});
assert.equal(failed, false, "a failed health response should report the server off");

let timedOut = false;
const timedOutResult = await checkServerHealth(
  "recovery-manager.replit.app",
  (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        timedOut = true;
        reject(new Error("aborted"));
      });
    }),
  10,
);
assert.equal(timedOutResult, false, "a stalled health check should report the server off");
assert.equal(timedOut, true, "a stalled health check should be aborted");

console.log("Server status checks passed: healthy, failed, and timed-out responses.");