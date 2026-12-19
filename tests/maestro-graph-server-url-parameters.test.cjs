const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = file => fs.readFileSync(file, "utf8");

test("Hydra is parsed as augmentation on the existing graph-server EntryPoint metadata", () => {
  const source = read("src/lib/personal-sparql.ts");
  assert.match(source, /const HYDRA_NS = "http:\/\/www\.w3\.org\/ns\/hydra\/core#"/);
  assert.match(source, /objects\(server, `\$\{HYDRA_NS\}search`\)/);
  assert.match(source, /objects\(searchNode, `\$\{HYDRA_NS\}mapping`\)/);
  assert.match(source, /urlParameters/);
  assert.doesNotMatch(source, /maestro-graph-server-index-v\d+/);
  assert.match(source, /hasher\.update\(file\)\.update\("\\0"\)\.update\(content\)\.update\("\\0"\)/);
  assert.match(source, /urlParameters: row\.urlParameters/);
  assert.ok(source.includes('dest === GRAPH.GRAPHS || dest === "builder"'));
  assert.ok(source.includes('file === "builder/url/builder.ttl"'));
  assert.match(source, /urlParameterBuilder/);
  assert.match(source, /ICU_NS/);
  assert.match(source, /buildGraphServerRequestUrl/);
  assert.doesNotMatch(source, /schema:defaultValue|mapping\.defaultValue/);
  assert.match(source, /return \{endpoints,digest\}/);
  assert.doesNotMatch(source, /readBrowserSeedTriples|loadGraphServerUrlParameterTemplate/);
});

test("Hydra metadata is persisted through the existing graph-server IndexedDB directory", () => {
  const directory = read("src/lib/graph-server-directory.ts");
  assert.match(directory, /maestroStorageSetPersistent\(GRAPH_SERVER_DIRECTORY_KEY, JSON\.stringify\(next\)\)/);
  assert.doesNotMatch(directory, /updateGraphServerUrlParameters/);
  assert.match(directory, /Hydra definitions are graph-server metadata, not user-local settings/);
  assert.match(directory, /filter\(\(\[group\]\) => group !== "Shared"\)/);
  assert.doesNotMatch(directory, /delete personalEntry\.urlParameters/);
  assert.match(directory, /normalizeUrlParameters\(item\.urlParameters\)/);
  assert.doesNotMatch(directory, /defaultValue/);
});

test("Graph Servers cards expose a read-only Settings dialog only when Hydra mappings exist", () => {
  const page = read("src/canvas/tab/view/page.tsx");
  const view = read("src/canvas/tab/view/view-components.tsx");
  const appbar = read("src/canvas/top/appbar-pane.tsx");
  assert.match(page, /urlParameters: endpoint\?\.urlParameters/);
  assert.match(view, /row\.urlParameters\?\.mappings\.length/);
  assert.match(view, /data-maestro-hydra-settings/);
  assert.match(view, /Read-only Hydra metadata/);
  assert.match(view, /hydraSettings\.urlParameters\.mappings\.map/);
  assert.doesNotMatch(view, /<input[^>]+hydraSettings|onChange=.*hydraSettings/);
  assert.doesNotMatch(appbar, /GraphServerUrlParametersButton/);
  assert.doesNotMatch(read("src/canvas/top/appbar.tsx"), /defaultValue/);
});

test("personal graph-server session snapshots project Hydra mappings directly from EntryPoint RDF in the gs graph", () => {
  const source = read("src/lib/client-personal-graph-servers.ts");
  assert.match(source, /HYDRA_SEARCH/);
  assert.match(source, /HYDRA_TEMPLATE/);
  assert.match(source, /HYDRA_MAPPING/);
  assert.match(source, /HYDRA_VARIABLE/);
  assert.match(source, /HYDRA_PROPERTY/);
  assert.match(source, /urlParametersByServer/);
  assert.doesNotMatch(source, /#courtesy-directory|directoryJson|urlParametersByUrl|parseGraphServerDirectory/);
  const snapshot = read("src/lib/client-digest-session.ts");
  assert.match(snapshot, /validServerUrlParameters/);
  assert.doesNotMatch(source, /defaultValue|SCHEMA_DEFAULT_VALUE/);
  assert.doesNotMatch(snapshot, /defaultValue/);
  assert.match(snapshot, /validServerUrlParameters/);
});
