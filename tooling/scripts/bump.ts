import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The repo root is the plugin folder; this script lives in `tooling/scripts/`. */
const REPO_ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..");

/**
 * Every file that carries the plugin's version, and how often it does. The
 * lockfile repeats it: once at the top and once for the root package, both
 * ahead of any dependency's version.
 */
export const VERSION_FILES: Record<string, number> = {
  ".claude-plugin/plugin.json": 1,
  ".codex-plugin/plugin.json": 1,
  ".cursor-plugin/plugin.json": 1,
  ".plugin/plugin.json": 1,
  "tooling/package.json": 1,
  "tooling/package-lock.json": 2,
};

export type Bump = "patch" | "minor" | "major";

export function nextVersion(current: string, bump: Bump): string {
  const match = current.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) throw new Error(`Not a plain x.y.z version: ${current}`);
  const [major, minor, patch] = match.slice(1).map(Number);
  switch (bump) {
    case "major":
      return `${major + 1}.0.0`;
    case "minor":
      return `${major}.${minor + 1}.0`;
    case "patch":
      return `${major}.${minor}.${patch + 1}`;
    default:
      throw new Error(`Expected patch, minor or major, got: ${String(bump)}`);
  }
}

/** Reads every version the repo declares, keyed by where it stands. */
export async function readVersions(root: string = REPO_ROOT): Promise<Record<string, string>> {
  const versions: Record<string, string> = {};
  for (const file of Object.keys(VERSION_FILES)) {
    const json = JSON.parse(await readFile(join(root, file), "utf8"));
    versions[file] = json.version;
    if (json.packages) versions[`${file} (root package)`] = json.packages[""].version;
  }
  return versions;
}

/** Raises the version in every file and returns the new one. */
export async function bumpVersion(bump: Bump, root: string = REPO_ROOT): Promise<string> {
  const versions = await readVersions(root);
  const distinct = [...new Set(Object.values(versions))];
  if (distinct.length !== 1) {
    throw new Error(`The versions differ, fix that first: ${JSON.stringify(versions, null, 2)}`);
  }
  const [current] = distinct;
  const next = nextVersion(current, bump);

  for (const [file, count] of Object.entries(VERSION_FILES)) {
    // Replace the text instead of re-serializing, so the formatting stays put.
    let text = await readFile(join(root, file), "utf8");
    let from = 0;
    for (let i = 0; i < count; i++) {
      const needle = `"version": "${current}"`;
      const at = text.indexOf(needle, from);
      if (at === -1) throw new Error(`${file} should hold ${needle} ${count} time(s)`);
      const replacement = `"version": "${next}"`;
      text = text.slice(0, at) + replacement + text.slice(at + needle.length);
      from = at + replacement.length;
    }
    await writeFile(join(root, file), text);
  }
  return next;
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;
if (isMain) {
  bumpVersion(process.argv[2] as Bump)
    // Only the version goes to stdout: the release action reads it from there.
    .then((version) => console.log(version))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
