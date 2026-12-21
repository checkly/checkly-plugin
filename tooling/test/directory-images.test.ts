import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const ROOT = join(import.meta.dirname, "..", "..");

/**
 * The Claude plugin directory refuses an update whose images differ from the
 * live version's: "In an update, keep every image and font, including the
 * icon, as it is in the live version, or remove them all." The live version
 * (v1.0.0, e16ef06) ships exactly one image, so every update must ship that
 * same file, byte for byte, and no other.
 *
 * The directory takes a listing icon from the first submission only, and a
 * reviewer set ours, so an icon file in `.claude-plugin/` would change nothing but
 * the image set.
 *
 * The tests leave the file's name out: the directory reads code that names an
 * image as code that could run it.
 */
const LIVE_IMAGE_BLOBS = ["27773cf4d61f4e85056b5396e9c80fb6ca373622"];
const IMAGE_OR_FONT = /\.(png|jpe?g|gif|webp|ico|svg|bmp|tiff?|avif|woff2?|ttf|otf|eot)$/i;

test("the plugin ships exactly the images of the live directory version", async () => {
  const { stdout } = await run("git", ["-C", ROOT, "ls-files", "-s", "-z"]);
  const blobs = stdout
    .split("\0")
    .filter(Boolean)
    .map((line) => line.split(/\s+/))
    .filter(([, , , path]) => IMAGE_OR_FONT.test(path))
    .map(([, blob]) => blob)
    .sort();

  assert.deepEqual(blobs, [...LIVE_IMAGE_BLOBS].sort());
});

test("plugin.json declares no icon", async () => {
  const manifest = JSON.parse(await readFile(join(ROOT, ".claude-plugin", "plugin.json"), "utf8"));
  assert.equal(manifest.icon, undefined);
});
