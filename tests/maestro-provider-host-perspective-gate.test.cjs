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

test("Ask before running scripts defaults off and fully bypasses permission lookup when disabled", () => {
  const settings = fs.readFileSync("src/canvas/sheet/settings.tsx", "utf8");
  const sheet = fs.readFileSync("src/canvas/sheet/settings-pane.tsx", "utf8");
  const host = fs.readFileSync("src/components/ui/maestro-provider-host.tsx", "utf8");
  assert.match(settings, /ASK_BEFORE_RUNNING_SCRIPTS_KEY = "maestro-ask-before-running-scripts"/);
  assert.match(settings, /useState\(false\)/);
  assert.match(sheet, /Ask before running scripts/);
  assert.match(sheet, /checked=\{askBeforeRunningScripts\}/);
  assert.match(host, /if \(!askBeforeRunningScripts \|\| !providerMarkupContainsScripts\(markup\)\) \{/);
  assert.match(host, /const permissions = await readClientProviderScriptPermissions\(\[providerUri\], signal, scope\)/);
  assert.match(host, /if \(!approved \|\| !foregroundReady \|\| !foregroundCoordinator \|\| !scriptPermissionSettingLoaded\) return;/);
});
