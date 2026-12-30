import { strict as assert } from "node:assert";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

import { parse } from "yaml";

const SKILLS = join(import.meta.dirname, "..", "..", "skills");

// `claude plugin validate` accepts front matter that a YAML parser refuses, so
// 1.1.1 and 1.1.2 shipped a `checkly` skill with a broken header.
test("every skill has front matter that parses, with its folder's name and a description", async () => {
  const entries = await readdir(SKILLS, { withFileTypes: true });
  const skills = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  assert.ok(skills.length > 0);

  for (const skill of skills) {
    const text = await readFile(join(SKILLS, skill, "SKILL.md"), "utf8");
    const header = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)?.[1];
    assert.ok(header, `${skill}: SKILL.md has no front matter`);

    let data: { name?: unknown; description?: unknown };
    try {
      data = parse(header) as typeof data;
    } catch (err) {
      assert.fail(`${skill}: the front matter is not valid YAML: ${(err as Error).message}`);
    }
    assert.equal(data.name, skill);
    assert.equal(typeof data.description, "string", `${skill}: description must be text`);
  }
});
