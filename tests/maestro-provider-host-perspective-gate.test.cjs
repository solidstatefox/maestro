const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("provider work starts only for the currently selected View Perspective", () => {
  const host = fs.readFileSync("src/components/ui/maestro-provider-host.tsx", "utf8");
  assert.match(host, /const selection = foregroundCoordinator\.getSelection\(\)/);
  assert.match(host, /selection\.tab !== "view" \|\| selection\.viewPanel !== "perspectives" \|\| selection\.selectedViewUri !== providerUri/);
  assert.ok(host.indexOf("selection.tab !== \"view\"") < host.indexOf("foregroundCoordinator.execute(scope"));
});
