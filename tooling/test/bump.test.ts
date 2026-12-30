import { strict as assert } from "node:assert";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { bumpVersion, nextVersion, readVersions, VERSION_FILES } from "../scripts/bump.ts";
import type { Bump } from "../scripts/bump.ts";

const ROOT = join(import.meta.dirname, "..", "..");

// Claude Code keeps the installed copy until `.claude-plugin/plugin.json` names
// a new version, and the Codex manifest names the ZIP for OpenAI.
test("every file that carries the version carries the same one", async () => {
  const versions = await readVersions();
  assert.equal(new Set(Object.values(versions)).size, 1, JSON.stringify(versions, null, 2));
});

test("nextVersion raises one part and resets the ones after it", () => {
  assert.equal(nextVersion("1.4.9", "patch"), "1.4.10");
  assert.equal(nextVersion("1.4.9", "minor"), "1.5.0");
  assert.equal(nextVersion("1.4.9", "major"), "2.0.0");
  assert.throws(() => nextVersion("1.4", "patch"), /x\.y\.z/);
  assert.throws(() => nextVersion("1.4.9", "huge" as Bump), /patch, minor or major/);
});

describe("bumpVersion", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "checkly-plugin-bump-"));
    for (const file of Object.keys(VERSION_FILES)) await cp(join(ROOT, file), join(root, file));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("changes the version everywhere and nothing else", async () => {
    const [current] = Object.values(await readVersions(root));
    const next = await bumpVersion("minor", root);

    assert.equal(next, nextVersion(current, "minor"));
    assert.deepEqual([...new Set(Object.values(await readVersions(root)))], [next]);
    for (const [file, count] of Object.entries(VERSION_FILES)) {
      const before = (await readFile(join(ROOT, file), "utf8")).split("\n");
      const after = (await readFile(join(root, file), "utf8")).split("\n");
      const changed = after.filter((line, i) => line !== before[i]);
      assert.equal(after.length, before.length, file);
      assert.equal(changed.length, count, file);
      for (const line of changed) assert.match(line, /^\s+"version": /);
    }
  });

  test("refuses when the files disagree", async () => {
    const file = join(root, ".cursor-plugin", "plugin.json");
    const text = await readFile(file, "utf8");
    await writeFile(file, text.replace(/"version": "[^"]+"/, '"version": "0.0.1"'));

    await assert.rejects(bumpVersion("patch", root), /versions differ/);
  });
});
