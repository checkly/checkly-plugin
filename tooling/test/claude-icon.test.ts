import { strict as assert } from "node:assert";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");
const ICON = join(ROOT, ".claude-plugin", "icon.png");

/**
 * The Claude plugin directory looks for the listing icon at
 * `.claude-plugin/icon.png` (a square PNG, 512–2048 px, under 2 MB). Naming
 * an image from `icon` in plugin.json instead is flagged twice: as a field
 * Claude Code ignores, and as a bundled image that code refers to.
 */
test("the Claude listing icon sits at .claude-plugin/icon.png", async () => {
  const buffer = await readFile(ICON);
  assert.equal(buffer.subarray(1, 4).toString("ascii"), "PNG", "expected a PNG file");
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  assert.equal(width, height, "icon must be square");
  assert.ok(width >= 512 && width <= 2048, `icon must be 512–2048 px, got ${width}`);
  assert.ok((await stat(ICON)).size < 2 * 1024 * 1024, "icon must be under 2 MB");
});

test("plugin.json leaves the icon to the .claude-plugin/icon.png convention", async () => {
  const manifest = JSON.parse(await readFile(join(ROOT, ".claude-plugin", "plugin.json"), "utf8"));
  assert.equal(manifest.icon, undefined);
});
