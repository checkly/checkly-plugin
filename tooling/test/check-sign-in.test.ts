import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

import { findDifferences } from "../scripts/check-sign-in.ts";
import { DISCOVERED_AUTH, SIGN_IN_ENDPOINTS } from "../scripts/package.ts";

const { mcpServers } = JSON.parse(
  await readFile(join(import.meta.dirname, "..", "..", ".mcp.json"), "utf8"),
);
const requestedScopes: string[] = mcpServers.checkly.scopes;

/** The published documents as they'd look when they match the repo. */
function published() {
  return {
    resource: {
      resource: DISCOVERED_AUTH.resource,
      authorization_servers: [DISCOVERED_AUTH.authorizationServerBase],
      scopes_supported: [...DISCOVERED_AUTH.scopesSupported],
    },
    openid: {
      authorization_endpoint: SIGN_IN_ENDPOINTS.authorizationUrl,
      token_endpoint: SIGN_IN_ENDPOINTS.tokenUrl,
      revocation_endpoint: DISCOVERED_AUTH.revocationUrl,
      userinfo_endpoint: DISCOVERED_AUTH.oidcUserinfoEndpoint,
      authorization_response_iss_parameter_supported: true,
      token_endpoint_auth_methods_supported: DISCOVERED_AUTH.tokenEndpointAuthMethodsSupported,
      scopes_supported: DISCOVERED_AUTH.oidcScopesSupported,
    },
  };
}

test("matching documents give no differences, whatever their order", () => {
  const { resource, openid } = published();
  resource.scopes_supported.reverse();
  assert.deepEqual(findDifferences({ resource, openid, requestedScopes }), []);
});

test("a scope the server adds shows up until it's requested or left out on purpose", () => {
  const { resource, openid } = published();
  resource.scopes_supported.push("checkly:new:read");
  const differences = findDifferences({ resource, openid, requestedScopes });
  assert.equal(differences.length, 2);
  assert.match(differences[0], /^scopesSupported: .*missing here: checkly:new:read$/);
  assert.match(differences[1], /^scopes in \.mcp\.json .*missing here: checkly:new:read$/);
});

test("a dropped scope, a moved endpoint and a missing list show up", () => {
  const { resource, openid } = published();
  resource.scopes_supported = resource.scopes_supported.filter((s) => s !== "checkly:rca:run");
  const differences = findDifferences({
    resource,
    openid: { ...openid, token_endpoint: "https://example.com/token", scopes_supported: undefined },
    requestedScopes,
  });
  assert.ok(differences.some((d) => d.startsWith("tokenUrl: ")));
  assert.ok(differences.some((d) => /no longer published: checkly:rca:run$/.test(d)));
  assert.ok(differences.some((d) => d.startsWith("oidcScopesSupported: Checkly no longer")));
});
