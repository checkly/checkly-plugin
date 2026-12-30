import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";

import { Resvg } from "@resvg/resvg-js";

/** The repo root is the plugin folder; this script lives in `tooling/scripts/`. */
const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..");
const run = promisify(execFile);

/**
 * Files that ship verbatim in the plugin ZIP. Everything else in the repo is
 * tooling (sync script, tests, CI, other agents' manifests) and must not ship.
 *
 * OpenAI requires the ZIP to contain a single plugin root with no secrets, so
 * the list is built from `git ls-files` and filtered here: untracked files
 * such as `.env` or `node_modules/` can never slip in.
 *
 * `.app.json` stays out: directory submissions can't reference a registered
 * MCP app ("Directory submissions must use With MCP and submit the MCP server
 * directly"). The repo keeps it for local Codex installs.
 *
 * The two compatibility manifests stay out as well, because the ZIP ships the
 * portable manifests generated from them instead.
 */
const PACKAGE_FILES = new Set(["LICENSE", "README.md"]);
const PACKAGE_DIRS = ["assets/", "skills/"];

/** Compatibility manifests in the repo: the source for the portable ones. */
const SOURCE_MANIFEST = ".codex-plugin/plugin.json";
const SOURCE_MCP = ".mcp.json";

/** Portable manifests written into the ZIP root. */
const PORTABLE_MANIFEST = "plugin.json";
const PORTABLE_MCP = "mcp.json";

const PLUGIN_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json";
const MCP_SCHEMA = "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json";

/** Agent Plugins manifest fields. Everything else is client-specific. */
const PORTABLE_FIELDS = [
  "name",
  "version",
  "description",
  "author",
  "homepage",
  "repository",
  "license",
  "keywords",
] as const;

/** The repo declares Claude Code's `http`; the portable schema calls it this. */
const PORTABLE_TRANSPORTS: Record<string, string> = { http: "streamable-http" };

type Manifest = { interface?: Record<string, unknown>; [key: string]: unknown };
type McpServer = { type?: string; scopes?: string[]; [key: string]: unknown };
type McpConfig = { mcpServers: Record<string, McpServer>; [key: string]: unknown };

/**
 * Turn the Codex compatibility manifest into the portable `plugin.json` the
 * plugin directory expects: identity at the root, OpenAI's presentation under
 * `extensions["com.openai"]`. "When extensions.com.openai is an object, it
 * replaces the entire .codex-plugin/plugin.json overlay", so the ZIP ships one
 * manifest, not both.
 *
 * `skills` and `mcpServers` are dropped because portable packages discover
 * those by path (`skills/`, `mcp.json`), and the manifest schema has no such
 * fields. `apps` is dropped because `.app.json` isn't shipped and a directory
 * submission may not reference a registered app.
 */
export function toPortableManifest(manifest: Manifest): Manifest {
  const portable: Manifest = { $schema: PLUGIN_SCHEMA };
  for (const field of PORTABLE_FIELDS) {
    if (manifest[field] !== undefined) portable[field] = manifest[field];
  }
  const openai = {
    ...(manifest.extensions as Record<string, object> | undefined)?.["com.openai"],
    ...(manifest.interface ? { interface: manifest.interface } : {}),
  };
  if (Object.keys(openai).length > 0) portable.extensions = { "com.openai": openai };
  return portable;
}

/**
 * Turn the repo's `.mcp.json` into the portable `mcp.json`.
 *
 * The transport is renamed: the Agent Plugins schema knows `stdio`,
 * `streamable-http` and `sse`, and the repo's `http` is the Claude Code and
 * Codex spelling that those clients read on a marketplace install. The portal
 * recorded a plugin uploaded with `http` as `transport: "http"` and attached no
 * app to it, so the portable name is what a submission should carry.
 *
 * OpenAI reads OAuth settings from `extensions["com.openai"].auth`, which the
 * repo file never declares, so the scopes move to `baseScopes` and the
 * top-level `scopes` key - which the portable schema has no field for - is
 * dropped.
 *
 * `authorizationUrl` and `tokenUrl` are required for `oauth` even though the
 * server publishes discovery metadata. They are the endpoints
 * `auth.checklyhq.com/.well-known/oauth-authorization-server` lists, the
 * authorization server `api.checklyhq.com/.well-known/oauth-protected-resource/mcp`
 * names.
 *
 * `client.mode` is `cimd`: `auth.checklyhq.com` advertises no registration
 * endpoint, so Dynamic Client Registration is unavailable, and a `provided`
 * client would need a client ID we don't have. A Client Identifier Metadata
 * Document works - a connector created with it completed OAuth against the
 * tenant - and needs no client registration at all.
 *
 * `defaultScopes` is empty so only `baseScopes` is requested. ChatGPT otherwise
 * falls back to every scope the server advertises, which would grant scopes the
 * plugin doesn't request, such as `checkly:environment-variables:write`, whose
 * tools OpenAI's review flagged as soliciting secrets.
 */
/**
 * The OAuth settings the portal discovered when the live 1.0.0 version was
 * connected, from `api.checklyhq.com/.well-known/oauth-protected-resource/mcp`
 * and `auth.checklyhq.com/.well-known/openid-configuration`. A ZIP whose auth
 * block leaves them out stages them as "Removed": the portal says settings
 * "come from mcp.json" and Removed ones "will be cleared or reset to their
 * defaults when you go live". Staged without them, reconnecting failed on
 * Checkly's sign-in page; the likely cause is the missing `resource`, which
 * gives the `checkly:*` scopes their audience. Keep these in step with the two
 * discovery documents; `check-sign-in.ts` compares them every week.
 */
export const DISCOVERED_AUTH = {
  resource: "https://api.checklyhq.com/mcp",
  authorizationServerBase: "https://auth.checklyhq.com/",
  scopesSupported: [
    "checkly:account:read",
    "checkly:account:invite",
    "checkly:checks:read",
    "checkly:checks:write",
    "checkly:checks:run",
    "checkly:incidents:read",
    "checkly:incidents:write",
    "checkly:environment-variables:read",
    "checkly:environment-variables:write",
    "checkly:status-pages:read",
    "checkly:rca:read",
    "checkly:rca:run",
    "checkly:test-sessions:read",
    "checkly:assets:read",
    "checkly:usage:read",
    "checkly:error-groups:read",
    "checkly:error-groups:write",
    "checkly:projects:read",
    "checkly:projects:write",
    "checkly:billing:read",
    "checkly:billing:write",
    "checkly:on-call:read",
    "checkly:on-call:write",
    "checkly:response-incidents:read",
    "checkly:response-incidents:write",
  ],
  revocationUrl: "https://auth.checklyhq.com/oauth/revoke",
  tokenEndpointAuthMethodsSupported: [
    "client_secret_basic",
    "client_secret_post",
    "private_key_jwt",
    "none",
  ],
  authorizationResponseIssParameterSupported: true,
  oidcEnabled: true,
  oidcConfigurationUrl: "https://auth.checklyhq.com/.well-known/openid-configuration",
  oidcUserinfoEndpoint: "https://auth.checklyhq.com/userinfo",
  oidcScopesSupported: [
    "address",
    "created_at",
    "email",
    "email_verified",
    "family_name",
    "given_name",
    "identities",
    "name",
    "nickname",
    "offline_access",
    "openid",
    "phone",
    "picture",
    "profile",
  ],
};

/** Where OpenAI sends people to sign in, from the same documents. */
export const SIGN_IN_ENDPOINTS = {
  authorizationUrl: "https://auth.checklyhq.com/authorize",
  tokenUrl: "https://auth.checklyhq.com/oauth/token",
};

export function toPortableMcpConfig(config: McpConfig): McpConfig {
  const mcpServers = Object.fromEntries(
    Object.entries(config.mcpServers).map(([name, { type, scopes, ...server }]) => [
      name,
      {
        ...(type ? { type: PORTABLE_TRANSPORTS[type] ?? type } : {}),
        ...server,
        ...(scopes?.length
          ? {
              extensions: {
                "com.openai": {
                  auth: {
                    type: "oauth",
                    ...SIGN_IN_ENDPOINTS,
                    client: { mode: "cimd" },
                    baseScopes: scopes,
                    defaultScopes: [],
                    ...DISCOVERED_AUTH,
                  },
                },
              },
            }
          : {}),
      },
    ]),
  );
  return { $schema: MCP_SCHEMA, mcpServers };
}

/** Side of the square PNG logos rendered into the ZIP. */
const LOGO_SIZE = 512;

/**
 * Make an SVG square by widening its viewBox around the drawing and dropping
 * its fixed width and height, so it renders square without being stretched.
 */
export function squareSvg(svg: string): string {
  const root = svg.match(/<svg\b[^>]*>/)?.[0];
  const viewBox = root?.match(/\bviewBox="([^"]+)"/)?.[1];
  if (!root || !viewBox) throw new Error("the logo SVG needs a viewBox on its root element");
  const [x, y, width, height] = viewBox
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const size = Math.max(width, height);
  const square = [x - (size - width) / 2, y - (size - height) / 2, size, size].join(" ");
  const squared = root
    .replace(/\s(width|height)="[^"]*"/g, "")
    .replace(/\bviewBox="[^"]+"/, `viewBox="${square}"`);
  return svg.replace(root, squared);
}

type RenderedImage = { source: string; entry: string; data: Buffer };

/**
 * OpenAI's submission wants square PNGs for `logo` and `composerIcon`, but the
 * Claude plugin directory refuses an update whose images differ from the live
 * version's, and that version ships one SVG. The repo keeps the SVG; the ZIP
 * gets a square PNG rendered from it, and the portable manifest points there.
 */
export async function rasterizeInterfaceSvgs(
  root: string,
  ui: Record<string, unknown> = {},
): Promise<{ interface: Record<string, unknown>; images: RenderedImage[] }> {
  const images = new Map<string, RenderedImage>();
  const rewritten: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(ui)) {
    if (typeof value !== "string" || !/^\.\/.+\.svg$/.test(value)) {
      rewritten[key] = value;
      continue;
    }
    const pngPath = value.replace(/\.svg$/, ".png");
    if (!images.has(value)) {
      const svg = await readFile(join(root, value), "utf8");
      const data = new Resvg(squareSvg(svg), {
        fitTo: { mode: "width", value: LOGO_SIZE },
      })
        .render()
        .asPng();
      images.set(value, { source: value.slice(2), entry: pngPath.slice(2), data });
    }
    rewritten[key] = pngPath;
  }
  return { interface: rewritten, images: [...images.values()] };
}

export function selectPackageFiles(trackedFiles: string[]): string[] {
  return trackedFiles.filter(
    (file) => PACKAGE_FILES.has(file) || PACKAGE_DIRS.some((dir) => file.startsWith(dir)),
  );
}

async function listTrackedFiles(root: string): Promise<string[]> {
  const { stdout } = await run("git", ["-C", root, "ls-files", "-z"]);
  return stdout.split("\0").filter(Boolean);
}

/**
 * Build the plugin ZIP at `outFile` from the tracked files under `root`.
 * Returns the list of files that were packaged.
 */
export async function createPackage({
  root,
  outFile,
}: {
  root: string;
  outFile: string;
}): Promise<string[]> {
  const source = JSON.parse(await readFile(join(root, SOURCE_MANIFEST), "utf8")) as Manifest;
  const { interface: ui, images } = await rasterizeInterfaceSvgs(root, source.interface);
  const manifest = toPortableManifest(source.interface ? { ...source, interface: ui } : source);
  const mcpConfig = toPortableMcpConfig(JSON.parse(await readFile(join(root, SOURCE_MCP), "utf8")));

  const rendered = new Set(images.map((image) => image.source));
  const verbatim = selectPackageFiles(await listTrackedFiles(root)).filter(
    (file) => !rendered.has(file),
  );
  await mkdir(dirname(outFile), { recursive: true });
  await rm(outFile, { force: true });
  // -X drops extra file attributes so the archive is reproducible across machines.
  await run("zip", ["-X", "-q", outFile, ...verbatim], { cwd: root });

  const staging = await mkdtemp(join(tmpdir(), "checkly-plugin-manifest-"));
  const generated = [PORTABLE_MANIFEST, PORTABLE_MCP, ...images.map((image) => image.entry)];
  try {
    await writeFile(join(staging, PORTABLE_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(join(staging, PORTABLE_MCP), `${JSON.stringify(mcpConfig, null, 2)}\n`);
    for (const image of images) {
      await mkdir(dirname(join(staging, image.entry)), { recursive: true });
      await writeFile(join(staging, image.entry), image.data);
    }
    await run("zip", ["-X", "-q", resolve(outFile), ...generated], { cwd: staging });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return [...verbatim, ...generated];
}

async function main() {
  const { values } = parseArgs({
    options: {
      out: { type: "string" },
    },
  });
  const manifest = JSON.parse(
    await readFile(join(REPO_ROOT, ".codex-plugin", "plugin.json"), "utf8"),
  );
  const outFile = resolve(
    REPO_ROOT,
    values.out ?? join("dist", `${manifest.name}-plugin-${manifest.version}.zip`),
  );
  const files = await createPackage({ root: REPO_ROOT, outFile });
  for (const file of files) {
    console.log(`packaged ${file}`);
  }
  console.log(`\n${files.length} file(s) written to ${outFile}`);
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (isMain) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
