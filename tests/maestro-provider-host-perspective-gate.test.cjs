const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("Perspective provider mounts are authorized by ownership scope, not provider URI equality", () => {
  const host = fs.readFileSync("src/components/ui/maestro-provider-host.tsx", "utf8");
  assert.doesNotMatch(host, /selection\.selectedViewUri !== providerUri/);
  assert.match(host, /const scope = providerScope \?\? \{tab:"view",ribbon:`perspectives:\$\{providerUri\}`\} as const/);
  assert.match(host, /foregroundCoordinator\.execute\(scope,[\s\S]*?foregroundGeneration\)/);
  assert.match(host, /selected Perspective and its implementation provider are distinct IDs/);
});
