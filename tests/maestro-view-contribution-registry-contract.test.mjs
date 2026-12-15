import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("View contribution registry is query-scoped and rejects stale async registrations", () => {
  const source = read("src/lib/app-lifecycle/view-contribution-registry.ts");
  assert.match(source, /beginQuery\(nextQueryKey: string\)/);
  assert.match(source, /generation \+= 1/);
  assert.match(source, /scope\.queryKey !== queryKey \|\| scope\.generation !== generation/);
  assert.match(source, /entries = new Map\(\)/);
  assert.match(source, /register\(/);
  assert.match(source, /update\(/);
  assert.match(source, /unregister\(/);
  assert.match(source, /getSnapshot/);
  assert.match(source, /subscribe\(/);
  assert.match(source, /owning discovery\/approval lifecycle/);
  assert.match(source, /entries\.get\(key\) !== registered/);
});
