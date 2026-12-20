import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);

/**
 * The repo root is the plugin folder for every marketplace (Claude Code's
 * `"source": "./"`, Codex's git URL, Cursor). A `package.json` beside a
 * lockfile there makes Claude Code install its dependencies on every user's
 * machine, and the Claude plugin directory holds such a plugin and blocks
 * `allowed-tools` grants beside the install. Dev tooling lives in `tooling/`.
 */
test("the plugin root ships no package manifest, lockfile or tooling code", async () => {
  const { stdout: top } = await run("git", ["rev-parse", "--show-toplevel"], {
    cwd: import.meta.dirname,
  });
  const { stdout } = await run("git", ["-C", top.trim(), "ls-files", "-z"]);
  const rootFiles = stdout.split("\0").filter((file) => file && !file.includes("/"));

  const tooling = rootFiles.filter(
    (file) =>
      ["package.json", "package-lock.json", "tsconfig.json"].includes(file) ||
      /\.(c|m)?(j|t)s$/.test(file),
  );
  assert.deepEqual(tooling, []);
});
