const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

const metadata = fs.readFileSync("src/lib/server-metadata.ts", "utf8");
const sheet = fs.readFileSync("src/canvas/sheet/settings-pane.tsx", "utf8");

const guardSource = fs.readFileSync("src/lib/sparql-read-guard.ts", "utf8");
const guardOutput = ts.transpileModule(guardSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const guardModule = { exports: {} };
new Function("require", "module", "exports", guardOutput)(() => { throw new Error("Unexpected guard import"); }, guardModule, guardModule.exports);
const isBoundedReadOnlySparql = guardModule.exports.isBoundedReadOnlySparql;

const metadataOutput = ts.transpileModule(metadata, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const metadataModule = { exports: {} };
const metadataImports = {
  "@/lib/sparql-request-attribution": { attributedSparqlFetch: async () => new Response("{}", { status: 200 }) },
  "@/lib/constants/graphs": { GRAPH: {}, resolveGraph: value => value },
  "@/constants": { GRAPH: {}, resolveGraph: value => value },
  "@/lib/client-personal-sparql": { personalContext: async () => null, selectPersonal: async () => null, updatePersonal: async () => null, askPersonal: async () => null },
  "@/lib/maestro-storage": { maestroStorageGetPersistent: async () => null, maestroStorageSetPersistent: async () => undefined },
  "pako": { deflate: value => value, inflate: value => value },
  "./graph-server-compiler-profile-cache": { forgetGraphServerCompilerProfile: () => undefined, rememberGraphServerCompilerProfile: () => undefined },
  "./graph-server-identification": { parseGraphDbSysInfo: () => null },
  "./sparql-builder": { createSparqlBuilder: () => ({ buildQuery: () => "SELECT * WHERE {}" }) },
};
new Function("require", "module", "exports", metadataOutput)((name) => {
  if (Object.hasOwn(metadataImports, name)) return metadataImports[name];
  throw new Error("Unexpected metadata import: " + name);
}, metadataModule, metadataModule.exports);
const isUnsupportedVirtuosoCapabilityError = metadataModule.exports.isUnsupportedVirtuosoCapabilityError;


test("Graph Server metadata v3 includes runtime-probed reasoning and Sponger capabilities", () => {
  assert.match(metadata, /schemaVersion: 3/);
  assert.match(metadata, /maestro-graph-server-metadata-v3/);
  assert.match(metadata, /discoverGraphServerReasoningCapabilities/);
  assert.match(metadata, /inferenceRuleSets: string\[\]/);
  assert.match(metadata, /sameAsValues: string\[\]/);
  assert.match(metadata, /ifpValues: string\[\]/);
  assert.match(metadata, /spongerModes: string\[\]/);
  assert.match(metadata, /VIRTUOSO_INFERENCE_RULE_CANDIDATES/);
  assert.match(metadata, /DEFINE input:inference/);
  assert.match(metadata, /DEFINE input:same-as/);
  assert.match(metadata, /DEFINE input:ifp/);
  assert.match(metadata, /DEFINE get:soft/);
  assert.match(metadata, /DEFINE input:grab-all/);
});

test("capability failures distinguish unsupported pragmas from transport and authentication failures", () => {
  assert.match(metadata, /SPARQL HTTP \(\?:400\|500\|501\)/);
  assert.match(metadata, /SP031/);
  assert.match(metadata, /X-Maestro-Upstream-Source/);
  assert.ok(metadata.includes("hasUpstreamSparqlResponse(error)"));
  assert.match(metadata, /if \(signal\?\.aborted\) throw error/);
  assert.match(metadata, /if \(isUnsupportedVirtuosoCapabilityError\(error\)\) return false/);
  assert.match(metadata, /throw error/);
});

test("Sheet exposes only options discovered for the selected graph server", () => {
  assert.match(sheet, /workspace\.fctEndpoints\.find/);
  assert.match(sheet, /const effectiveGraphMetadata =/);
  assert.match(sheet, /selectedGraphServer\.metadata\?\.schemaVersion === 3/);
  assert.match(sheet, /const liveGraphServerUrl = \(workspace\.queryTree\.attributes\.addr \?\? ""\)\.split\("@"\)\.slice\(1\)\.join\("@"\)\.trim\(\)/);
  assert.match(sheet, /selectedGraphServer && selectedGraphServer\.metadata\?\.schemaVersion === 3 && selectedGraphServer\.metadata\?\.endpoint === graphMetadataEndpoint/);
  assert.match(sheet, /discoveredGraphMetadata\?\.endpoint === graphMetadataEndpoint/);
  assert.match(sheet, /effectiveGraphMetadata\?\.reasoning/);
  assert.match(sheet, /reasoningCapabilities\.inferenceRuleSets\.map/);
  assert.match(sheet, /reasoningCapabilities\.sameAsValues\.map/);
  assert.match(sheet, /reasoningCapabilities\.ifpValues\.map/);
  assert.match(sheet, /reasoningCapabilities\.spongerModes\.map/);
  assert.match(sheet, /reasoningCapabilities\.spongerOnModes\.map/);
});

test("read guard admits only the bounded generated IFP and Sponger probe directives", () => {
  const query = body => body + "\nSELECT * WHERE { ?s ?p ?o }";
  assert.equal(isBoundedReadOnlySparql(query('DEFINE input:ifp "IFP"'), 10000), true);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE get:soft "replace"'), 10000), true);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE input:grab-all "yes"\nDEFINE input:grab-intermediate "yes"\nDEFINE input:grab-depth 5\nDEFINE input:grab-limit 500\nDEFINE input:grab-seealso <http://www.w3.org/2000/01/rdf-schema#seeAlso>\nDEFINE input:grab-seealso <http://xmlns.com/foaf/0.1/seeAlso>'), 10000), true);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE input:inference "urn:custom:rules"'), 10000), true);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE input:ifp "IFP_ANY"'), 10000), false);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE get:soft "other"'), 10000), false);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE input:grab-all "no"'), 10000), false);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE input:grab-depth 6'), 10000), false);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE input:grab-limit 1000'), 10000), false);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE input:grab-seealso <https://attacker.example/seeAlso>'), 10000), false);
  assert.equal(isBoundedReadOnlySparql(query('DEFINE sql:select-option "x"'), 10000), false);
});

test("empty FCT inference settings remain empty and emit no default inference pragma", () => {
  const query = fs.readFileSync("src/lib/fct-query.ts", "utf8");
  const translator = fs.readFileSync("src/lib/fct-sparql-translator.ts", "utf8");
  assert.match(query, /inference: ""/);
  assert.match(translator, /const inference = node\.attributes\.inference\?\.trim\(\);\s*if \(inference\) options\.push\(\{ name: "input:inference", value: inference \}\)/);
  assert.doesNotMatch(query, /inference:\s*["']https?:\/\/linkeddata\.uriburner\.com/);
});

test("Inference and Sponger section heading remains visible independently of discovered options", () => {
  assert.match(sheet, /<h3 className="text-sm font-semibold">Inference and Sponger<\/h3>/);
  assert.match(sheet, /Options are limited to capabilities probed on/);
});

test("proxy validation failures are not downgraded to unsupported Virtuoso capabilities", () => {
  const proxyValidation = new Error("SPARQL HTTP 400\nResponse headers:\nx-maestro-failure-origin: validation\nResponse body: SP031 syntax error");
  const upstreamUnsupported = new Error("SPARQL HTTP 400\nResponse headers:\nx-maestro-upstream-source: network\nx-maestro-upstream-status: 400\nResponse body: SP031 syntax error");
  assert.equal(isUnsupportedVirtuosoCapabilityError(proxyValidation), false);
  assert.equal(isUnsupportedVirtuosoCapabilityError(upstreamUnsupported), true);
  assert.match(metadata, /const unsupported = hasUpstreamSparqlResponse\(error\)/);
});

test("RDF_GRAB permission denial disables Sponger without failing unrelated reasoning discovery", () => {
  assert.match(metadata, /spongerPermissionDenied: boolean/);
  assert.match(metadata, /No permission to execute procedure DB\\.DBA\\.RDF_GRAB/);
  assert.match(metadata, /customInferenceRuleSets:true, spongerPermissionDenied/);
  assert.match(sheet, /Sponger is not available to the current endpoint identity/);
});

test("invalid Virtuoso BIF registry names are excluded without discarding other capabilities", () => {
  const isExecutableBifName = metadataModule.exports.isExecutableBifName;
  assert.equal(isExecutableBifName("bif_length"), true);
  assert.equal(isExecutableBifName("st_geometryn"), true);
  assert.equal(isExecutableBifName("example.proc_name"), false);
  assert.equal(isExecutableBifName("http://example.com/function"), false);
  assert.match(metadata, /bifIssues\.push\(\{index,name:canonicalName,reason\}\)/);
  assert.match(metadata, /complete: bifIssues\.length === 0 && functions\.length === count/);
  assert.match(metadata, /registryFunctionCount: count, functions, issues: bifIssues/);
  assert.match(metadata, /typeof metadata\.bif\?\.complete !== "boolean"/);
  assert.match(metadata, /typeof parsed\.bif\?\.complete !== "boolean"/);
  assert.match(metadata, /Graph Server metadata must have a consistent validated BIF function count before caching/);
  assert.match(metadata, /partial BIF catalogs retain their valid entries and issue diagnostics/);
  assert.match(metadata, /Graph Server metadata has an inconsistent BIF function count and cannot be persisted/);
  assert.match(sheet, /BIF catalog is partial:/);
});

test("capability discovery error popover occupies its own row above explanation and retry", () => {
  assert.match(sheet, /<div className="space-y-2">\s*<div className="flex items-center"><ErrorDetails prefix="Graph-server capability discovery" error=\{graphMetadataError\} \/><\/div>\s*<div className="flex items-center gap-2 text-xs">[\s\S]*?Capability discovery could not be completed\.[\s\S]*?<Button[\s\S]*?>Retry<\/Button>/);
});

test("BIF count and registry transport failures preserve independently discovered reasoning", () => {
  assert.match(metadata, /const partialBifResult = async/);
  assert.match(metadata, /countResult = await select\(endpoint, bifCountQuery\(\), signal, transport, requestTimeoutMs\);[\s\S]*?catch \(error\) \{\s*return partialBifResult\(error\);/);
  assert.match(metadata, /bif:\{complete:false,functionCount:0,functions:\[\](?: as BifFunctionMetadata\[\])?,issues:\[issue\]\}/);
  assert.match(metadata, /reasoning,\s*compilerCapabilities,\s*bif:/);
  assert.match(metadata, /registryFunctionCount: count, functions, issues: bifIssues/);
});

test("Settings distinguishes unknown software identity from confirmed generic SPARQL", () => {
  assert.match(sheet, /software identity remains unknown/);
  assert.match(sheet, /does not establish that the endpoint is non-Virtuoso/);
  assert.match(sheet, /positively identified as a generic SPARQL server/);
});

test("partial BIF diagnostics expose rejected registry names without inventing an unknown count", () => {
  assert.match(sheet, /registryFunctionCount === undefined/);
  assert.match(sheet, /BIF catalog could not be fully enumerated; no registry count was available/);
  assert.match(sheet, /effectiveGraphMetadata\.bif\.issues\.map/);
  assert.match(sheet, /issue\.name \? <code>\{issue\.name\}<\/code>/);
  assert.doesNotMatch(sheet, /functionCount\} of \{effectiveGraphMetadata\.bif\.registryFunctionCount \?\? effectiveGraphMetadata\.bif\.functionCount/);
});
