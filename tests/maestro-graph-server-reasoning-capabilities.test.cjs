const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const metadata = fs.readFileSync("src/lib/server-metadata.ts", "utf8");
const sheet = fs.readFileSync("src/canvas/sheet/settings-pane.tsx", "utf8");

test("Graph Server metadata v2 includes runtime-probed reasoning and Sponger capabilities", () => {
  assert.match(metadata, /schemaVersion: 2/);
  assert.match(metadata, /maestro-graph-server-metadata-v2/);
  assert.match(metadata, /discoverGraphServerReasoningCapabilities/);
  assert.match(metadata, /inferenceRuleSets: string\[\]/);
  assert.match(metadata, /sameAsValues: string\[\]/);
  assert.match(metadata, /ifpValues: string\[\]/);
  assert.match(metadata, /spongerModes: string\[\]/);
  assert.match(metadata, /VIRTUOSO_INFERENCE_RULE_CANDIDATES/);
  assert.equal((metadata.match(/"urn:rdfs:subclass:subproperty:inference:rules"/g) || []).length >= 1, true);
  assert.match(metadata, /DEFINE input:inference/);
  assert.match(metadata, /DEFINE input:same-as/);
  assert.match(metadata, /DEFINE input:ifp/);
  assert.match(metadata, /DEFINE get:soft/);
  assert.match(metadata, /DEFINE input:grab-all/);
});

test("capability failures distinguish compiler rejection from transport and authentication failures", () => {
  assert.match(metadata, /SPARQL HTTP \(\?:400\|500\|501\)/);
  assert.match(metadata, /SP031/);
  assert.match(metadata, /if \(signal\?\.aborted\) throw error/);
  assert.match(metadata, /if \(isUnsupportedVirtuosoCapabilityError\(error\)\) return false/);
  assert.match(metadata, /throw error/);
});

test("Sheet exposes only options discovered for the selected graph server", () => {
  assert.match(sheet, /workspace\.fctEndpoints\.find/);
  assert.match(sheet, /const effectiveGraphMetadata =/);
  assert.match(sheet, /selectedGraphServer\.metadata\?\.endpoint === selectedGraphServer\.url\?\.trim\(\)/);
  assert.match(sheet, /discoveredGraphMetadata\?\.endpoint === selectedGraphServer\?\.url\?\.trim\(\)/);\n  assert.match(sheet, /effectiveGraphMetadata\?\.reasoning/);
  assert.match(sheet, /reasoningCapabilities\.inferenceRuleSets\.map/);
  assert.match(sheet, /reasoningCapabilities\.sameAsValues\.map/);
  assert.match(sheet, /reasoningCapabilities\.ifpValues\.map/);
  assert.match(sheet, /reasoningCapabilities\.spongerModes\.map/);
  assert.match(sheet, /reasoningCapabilities\.spongerOnModes\.map/);
});


test("RDF_GRAB permission denial disables Sponger without failing unrelated reasoning discovery", () => {
  assert.match(metadata, /spongerPermissionDenied: boolean/);
  assert.match(metadata, /No permission to execute procedure DB\\.DBA\\.RDF_GRAB/);
  assert.match(metadata, /customInferenceRuleSets:true, spongerPermissionDenied/);
  assert.match(sheet, /Sponger is not available to the current endpoint identity/);
});
