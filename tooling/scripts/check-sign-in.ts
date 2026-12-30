import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { DISCOVERED_AUTH, SIGN_IN_ENDPOINTS } from "./package.ts";

/** The repo root is the plugin folder; this script lives in `tooling/scripts/`. */
const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..");

/** The two documents Checkly publishes about signing in to the MCP server. */
export const RESOURCE_DOCUMENT =
  "https://api.checklyhq.com/.well-known/oauth-protected-resource/mcp";
export const OPENID_DOCUMENT = DISCOVERED_AUTH.oidcConfigurationUrl;

/**
 * Scopes the server offers and the plugin leaves out on purpose. The reasons
 * are in `test/plugin-config.test.ts`. A scope the server adds has to land
 * either here or in `.mcp.json`, so new tools don't go unnoticed.
 */
export const LEFT_OUT_SCOPES = [
  "checkly:billing:write",
  "checkly:environment-variables:write",
  "checkly:error-groups:read",
  "checkly:error-groups:write",
  "checkly:projects:read",
  "checkly:projects:write",
];

type Json = Record<string, unknown>;

/** What only one of the two lists holds, or nothing when they match. */
function compareLists(label: string, ours: readonly string[], published: unknown): string[] {
  if (!Array.isArray(published)) return [`${label}: Checkly no longer publishes this list`];
  const missing = published.filter((entry) => !ours.includes(entry));
  const extra = ours.filter((entry) => !published.includes(entry));
  return [
    ...(missing.length ? [`${label}: published but missing here: ${missing.join(", ")}`] : []),
    ...(extra.length ? [`${label}: here but no longer published: ${extra.join(", ")}`] : []),
  ];
}

/** Compares the hand-kept settings with the published ones; one line per difference. */
export function findDifferences({
  resource,
  openid,
  requestedScopes,
}: {
  resource: Json;
  openid: Json;
  requestedScopes: string[];
}): string[] {
  const values: [label: string, ours: unknown, published: unknown][] = [
    ["resource", DISCOVERED_AUTH.resource, resource.resource],
    ["authorizationUrl", SIGN_IN_ENDPOINTS.authorizationUrl, openid.authorization_endpoint],
    ["tokenUrl", SIGN_IN_ENDPOINTS.tokenUrl, openid.token_endpoint],
    ["revocationUrl", DISCOVERED_AUTH.revocationUrl, openid.revocation_endpoint],
    ["oidcUserinfoEndpoint", DISCOVERED_AUTH.oidcUserinfoEndpoint, openid.userinfo_endpoint],
    [
      "authorizationResponseIssParameterSupported",
      DISCOVERED_AUTH.authorizationResponseIssParameterSupported,
      openid.authorization_response_iss_parameter_supported ?? false,
    ],
  ];
  return [
    ...values
      .filter(([, ours, published]) => ours !== published)
      .map(([label, ours, published]) => `${label}: ${ours} here, ${published} published`),
    ...compareLists(
      "authorizationServerBase",
      [DISCOVERED_AUTH.authorizationServerBase],
      resource.authorization_servers,
    ),
    ...compareLists("scopesSupported", DISCOVERED_AUTH.scopesSupported, resource.scopes_supported),
    ...compareLists(
      "scopes in .mcp.json and LEFT_OUT_SCOPES",
      [...requestedScopes, ...LEFT_OUT_SCOPES],
      resource.scopes_supported,
    ),
    ...compareLists(
      "tokenEndpointAuthMethodsSupported",
      DISCOVERED_AUTH.tokenEndpointAuthMethodsSupported,
      openid.token_endpoint_auth_methods_supported,
    ),
    ...compareLists(
      "oidcScopesSupported",
      DISCOVERED_AUTH.oidcScopesSupported,
      openid.scopes_supported,
    ),
  ];
}

async function fetchJson(url: string): Promise<Json> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${url} answered ${res.status} ${res.statusText}`);
  return (await res.json()) as Json;
}

async function main() {
  const mcp = JSON.parse(await readFile(join(REPO_ROOT, ".mcp.json"), "utf8"));
  const [resource, openid] = await Promise.all([
    fetchJson(RESOURCE_DOCUMENT),
    fetchJson(OPENID_DOCUMENT),
  ]);
  const differences = findDifferences({
    resource,
    openid,
    requestedScopes: mcp.mcpServers.checkly.scopes,
  });
  if (differences.length === 0) {
    console.log("The sign-in settings match what Checkly publishes.");
    return;
  }
  console.error("The sign-in settings differ from what Checkly publishes:");
  for (const difference of differences) console.error(`- ${difference}`);
  process.exitCode = 1;
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
