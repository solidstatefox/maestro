const fs = require("node:fs");
const test = require("node:test");
const assert = require("node:assert/strict");
const sheet = fs.readFileSync("src/canvas/sheet/settings-pane.tsx", "utf8");
const metadata = fs.readFileSync("src/lib/server-metadata.ts", "utf8");
const authority = fs.readFileSync("src/lib/app-lifecycle/actor-query-authority.ts", "utf8");
const discovery = fs.readFileSync("src/lib/app-lifecycle/view-discovery.ts", "utf8");
const cache = fs.readFileSync("src/lib/client-query-cache.ts", "utf8");

test("Settings metadata discovery runs inside an independent XState actor with explicit workspace identity", () => {
  assert.match(sheet, /createMaestroViewDiscoveryController<GraphServerMetadata>.*graph-server-metadata/);
  assert.match(sheet, /graphMetadataActor\.discover\(discoveryKey, async signal/);
  assert.match(sheet, /X-Maestro-Workspace-Id/);
  assert.match(sheet, /workspace\.queryWorkspaceId/);
  assert.match(sheet, /loadGraphServerMetadata\(endpoint, signal, transport/);
  assert.match(discovery, /runActorQuery\(owner, signal, input\.execute\)/);
  assert.match(authority, /"graph-server-metadata"/);
  assert.match(cache, /queryWorkspaces\.get\(id\)/);
  assert.match(cache, /"graph-server-metadata"\]\.includes\(query\.actorOwner\)/);
});

test("metadata discovery failure uses the shared full-diagnostic error popover", () => {
  assert.match(sheet, /<ErrorDetails prefix="Graph-server capability discovery" error=\{graphMetadataError\} \/>/);
  assert.doesNotMatch(sheet, /CopyGraphMetadataErrorButton|Copy discovery error/);
  assert.doesNotMatch(sheet, /<pre[^>]*>\{graphMetadataError\}<\/pre>/);
});

test("selected endpoint metadata must match both endpoint identity and current schema", () => {
  assert.match(sheet, /selectedGraphServer\?\.metadata\?\.schemaVersion === 3 && selectedGraphServer\?\.metadata\?\.endpoint === endpoint/);
  assert.match(sheet, /selectedGraphServer\.metadata\?\.schemaVersion === 3 && selectedGraphServer\.metadata\?\.endpoint === selectedGraphServer\.url\?\.trim\(\)/);
  assert.match(sheet, /discoveredGraphMetadata\?\.endpoint === selectedGraphServer\?\.url\?\.trim\(\)/);
  assert.doesNotMatch(sheet, /URIBurner|UB metadata fallback/i);
});

test("unknown software identity is not converted into a confirmed generic server", () => {
  assert.match(metadata, /Graph-server software identification returned no usable product/);
  assert.match(metadata, /if \(!\/virtuoso\/i\.test\(software\.product\)\)/);
  assert.match(metadata, /hasVirtuosoFingerprint/);
  assert.match(metadata, /const unsupported = !hasVirtuosoFingerprint/);
});

test("graph metadata schema v3 invalidates old endpoint classifications", () => {
  assert.match(metadata, /schemaVersion: 3/);
  assert.match(metadata, /maestro-graph-server-metadata-v3/);
  assert.match(metadata, /metadata\.schemaVersion !== 3/);
});
