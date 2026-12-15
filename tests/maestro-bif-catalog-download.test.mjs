import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/canvas/sheet/settings-pane.tsx", import.meta.url), "utf8");

assert.match(source, /function downloadBifCatalogDiagnostics\(/);
assert.match(source, /lines\.join\("\\n"\)/);
assert.match(source, /anchor\.download = "maestro-bif-catalog-diagnostics\.txt"/);
assert.match(source, /Download diagnostics \(\.txt\)/);
assert.match(source, /onClick=\{\(\) => downloadBifCatalogDiagnostics\(effectiveGraphMetadata\.bif!, graphMetadataEndpoint\)\}/);
assert.match(source, /\(bif\.issues \?\? \[\]\)\.map\(issue =>/);

const partialCatalogBlock = source.slice(source.indexOf("{effectiveGraphMetadata?.bif && !effectiveGraphMetadata.bif.complete"), source.indexOf("{!reasoningCapabilities && graphMetadataStatus === \"idle\""));
assert.doesNotMatch(partialCatalogBlock, /<ul|<li|bif\.issues\.map/);
assert.doesNotMatch(partialCatalogBlock, /Invalid or unreadable entries were excluded/);

console.log("BIF catalog diagnostics download regression passed.");
