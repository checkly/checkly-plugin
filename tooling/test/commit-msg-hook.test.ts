import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");

/** Runs the commit-msg hook as git does: from the repo root, with the message file as `$1`. */
async function runHook(message: string, toArg: (file: string) => string) {
  const config = await readFile(join(REPO_ROOT, "tooling", "simple-git-hooks.json"), "utf8");
  const hook = (JSON.parse(config) as Record<string, string>)["commit-msg"];
  assert.ok(hook);

  const dir = await mkdtemp(join(tmpdir(), "commit-msg-"));
  try {
    const file = join(dir, "COMMIT_EDITMSG");
    await writeFile(file, `${message}\n`);
    return spawnSync("sh", ["-c", hook, "commit-msg", toArg(file)], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Git passes `.git/COMMIT_EDITMSG`, relative to the repo root, in a normal
// checkout. A fresh install leaves a stray `tooling/.git/`, and commitlint then
// resolves a relative path against `tooling/`. That broke the daily sync.
test("the commit-msg hook accepts a message file relative to the repo root", async () => {
  const result = await runHook("chore: sync skills", (file) => relative(REPO_ROOT, file));
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

// In a git worktree, git passes an absolute path.
test("the commit-msg hook accepts an absolute message file", async () => {
  const result = await runHook("chore: sync skills", (file) => file);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("the commit-msg hook still rejects a message off the convention", async () => {
  const result = await runHook("sync skills", (file) => relative(REPO_ROOT, file));
  assert.equal(result.status, 1);
  assert.match(result.stdout, /type-empty/);
});
