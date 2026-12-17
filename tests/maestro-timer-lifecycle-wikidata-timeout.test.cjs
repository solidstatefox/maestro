const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

test("elapsed timer and lifecycle phase have independent preferences", () => {
  const settings = read("src/canvas/sheet/settings.tsx");
  const pane = read("src/canvas/sheet/settings-pane.tsx");
  const logging = read("src/lib/maestro-client-logging.ts");
  const status = read("src/components/ui/elapsed-status.tsx");
  assert.match(settings, /useBrowserLifecycleDetailsSettings/);
  assert.match(settings, /maestro-lifecycle-details-enabled/);
  assert.match(logging, /configureMaestroLifecycleDetails/);
  assert.match(logging, /getMaestroLifecycleDetailsEnabled/);
  assert.match(status, /lifecycleDetailsEnabled && <span[^>]*>\{phase\}/);
  assert.match(status, /timersEnabled && hasDispatched/);
  assert.match(pane, /<Label htmlFor="maestro-timers-enabled">Timer<\/Label>/);
  assert.match(pane, /<Label htmlFor="maestro-lifecycle-details-enabled">Lifecycle details<\/Label>/);
});

test("Wikidata FCT transport does not send the unsupported timeout form field", () => {
  const route = read("src/app/proxy/api/fct/route.ts");
  assert.match(route, /function isWikidataEndpoint\(endpoint: string\)/);
  assert.match(route, /wikidata\\\\?\.org/);
  assert.match(route, /timeoutMs >= 1000 && !isWikidataEndpoint\(url\)/);
  assert.match(route, /WDQS rejects this non-standard/);
  assert.match(route, /signal: requestSignal/);
});
