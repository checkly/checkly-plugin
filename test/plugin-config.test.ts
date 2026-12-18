import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

const EXPECTED_CHECKLY_SCOPES = [
  "checkly:account:read",
  "checkly:account:invite",
  "checkly:checks:read",
  "checkly:checks:write",
  "checkly:checks:run",
  "checkly:incidents:read",
  "checkly:incidents:write",
  "checkly:environment-variables:read",
  "checkly:status-pages:read",
  "checkly:rca:read",
  "checkly:rca:run",
  "checkly:test-sessions:read",
  "checkly:assets:read",
  "checkly:usage:read",
  "checkly:on-call:read",
  "checkly:on-call:write",
  "checkly:response-incidents:read",
  "checkly:response-incidents:write",
];

// Left out on purpose: environment variable writes, error groups, projects and billing.
test("Checkly MCP requests exactly the agreed OAuth scopes", async () => {
  const config = JSON.parse(await readFile(join(import.meta.dirname, "..", ".mcp.json"), "utf8"));

  assert.deepEqual(config.mcpServers.checkly.scopes, EXPECTED_CHECKLY_SCOPES);
});
