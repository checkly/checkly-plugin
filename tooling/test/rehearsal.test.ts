import { test } from "node:test";
test("rehearsal: fails on purpose", () => {
  throw new Error("on purpose");
});
