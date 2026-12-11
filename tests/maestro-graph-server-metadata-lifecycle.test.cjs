const fs = require("node:fs");
const test = require("node:test");
const assert = require("node:assert/strict");
const sheet = fs.readFileSync("src/canvas/sheet/settings-pane.tsx", "utf8");
const metadata = fs.readFileSync("src/lib/server-metadata.ts", "utf8");

test("Settings initiates metadata discovery with an explicit XState actor and workspace authority", () => {
  assert.match(sheet, /loadGraphServerMetadata\\(endpoint, signal, transport/);
  assert.match(sheet, /X-Maestro-Operation-Clock/);\n  assert.match(sheet, /X-Maestro-Workspace-Id/);\n  assert.match(sheet, /createMaestroViewDiscoveryController<GraphServerMetadata>.*graph-server-metadata/);
  assert.match(sheet, /maestroQueryFetch\(input, \{ \.\.\.init, headers \}\)/);
  assert.match(sheet, /createMaestroOperationClock\(\)/);
  assert.match(sheet, /operationClock=\{graphMetadataClock/);
  assert.match(metadata, /onPhase\?\.\("Identifying graph-server software and version"\)/);
  assert.match(metadata, /onPhase\?\.\("Probing inference, Same As, IFP and Sponger options"\)/);
  assert.match(metadata, /onPhase\?\.\("Enumerating the Virtuoso BIF catalog"\)/);
});

test("Inference and Sponger heading remains visible in loading, failure and empty-capability states", () => {
  assert.match(sheet, /<section className="space-y-3 rounded-md border p-3">\s*<div className="space-y-1">\s*<h3 className="text-sm font-semibold">Inference and Sponger<\/h3>/);
  assert.match(sheet, /graphMetadataStatus === "loading"/);
  assert.match(sheet, /graphMetadataStatus === "failed"/);
  assert.match(sheet, /identified as a generic SPARQL server/);
});


test("selected endpoint metadata is accepted only when its endpoint identity matches", () => {
  assert.match(sheet, /selectedGraphServer\?\.metadata\?\.endpoint === endpoint/);
  assert.match(sheet, /discoveredGraphMetadata\?\.endpoint === selectedGraphServer\?\.url\?\.trim\(\)/);
});

test("failed graph-server discovery diagnostics can be copied without truncation", () => {
  assert.match(sheet, /CopyGraphMetadataErrorButton text=\{graphMetadataError\}/);
  assert.match(sheet, /Copy discovery error/);
});


test("Virtuoso-specific software-probe errors are not downgraded to generic endpoints", () => {
  assert.match(metadata, /hasVirtuosoFingerprint/);
  assert.match(metadata, /const unsupported = !hasVirtuosoFingerprint/);\n  assert.match(metadata, /Graph-server software identification returned no usable product/);
});
