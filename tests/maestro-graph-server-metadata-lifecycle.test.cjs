const fs = require("node:fs");
const test = require("node:test");
const assert = require("node:assert/strict");
const sheet = fs.readFileSync("src/canvas/sheet/settings-pane.tsx", "utf8");
const clientCache = fs.readFileSync("src/lib/client-query-cache.ts", "utf8");
const identification = fs.readFileSync("src/lib/graph-server-identification.ts", "utf8");
const fctRoute = fs.readFileSync("src/app/proxy/api/fct/route.ts", "utf8");
const upstream = fs.readFileSync("src/lib/predicate-analytics-upstream.ts", "utf8");
const ts = require("typescript");
const metadata = fs.readFileSync("src/lib/server-metadata.ts", "utf8");
const sparqlRoute = fs.readFileSync("src/app/proxy/api/sparql/route.ts", "utf8");

test("Graph Server metadata hydration never probes the selected endpoint on a cache miss", () => {
  assert.match(metadata, /No saved Graph Server capability metadata found; waiting for user approval/);
  assert.match(metadata, /return null;/);
  assert.doesNotMatch(metadata, /captureCachedGraphServerIdentityResponses/);
  assert.match(metadata, /return Promise\.resolve\(notifyCached\(\)\)/);
  assert.match(metadata, /rememberGraphServerMetadata\(parsed\)/);
  assert.match(metadata, /readPersistedGraphServerMetadata\(key, requestSignal, scope\)/);
  assert.match(metadata, /export function probeGraphServerCapabilities/);
  assert.match(metadata, /true,\s*getCachedGraphServerMetadata\(key\) \?\? undefined, undefined, false\)/);
});

test("capability probes do not execute server identity, product, or version probes", () => {
  assert.match(metadata, /probeIdentity = false/);
  assert.match(metadata, /true,\s*getCachedGraphServerMetadata\(key\) \?\? undefined, undefined, false\)/);
  assert.doesNotMatch(metadata, /captureCachedGraphServerIdentityResponses/);
  assert.doesNotMatch(sheet, /server identity\/version response/);
});

test("completed empty BIF catalogs remain distinct from incomplete BIF enumeration", () => {
  assert.match(metadata, /bif:\{complete:true,functionCount:0,registryFunctionCount:0/);
  assert.match(metadata, /bif:\{complete:false,functionCount:0,registryEntries/);
  assert.match(metadata, /if \(!metadata\.bif\.complete\)/);
});

test("Sheet hydration is cache-only and the Probe Capabilities button is the live discovery entry point", () => {
  assert.ok(sheet.includes('setGraphMetadataStatus(metadata ? "ready" : "awaiting-probe")'));
  assert.ok(sheet.includes("loadGraphServerMetadata(endpoint, controller.signal, transport"));
  assert.ok(sheet.includes("probeGraphServerCapabilities(endpoint, controller.signal, transport"));
  assert.ok(sheet.includes(">Probe Capabilities</Button>"));
  assert.doesNotMatch(sheet, /createMaestroViewDiscoveryController|graphMetadataActor\.discover/);
  assert.ok(sheet.includes('headers.set("X-Maestro-Workspace-Id", workspace.queryWorkspaceId)'));
});

test("BIF consumers only read a completed saved catalog and cannot bypass the Sheet gate", () => {
  const derived = fs.readFileSync("src/canvas/left/derived-facet-button.tsx", "utf8");
  assert.ok(metadata.includes("export async function loadGraphServerBifCatalog"));
  assert.match(metadata, /No saved BIF catalog is available\. Use Probe Capabilities in the Sheet/);
  assert.match(metadata, /The saved BIF catalog is incomplete\. Use Probe Capabilities in the Sheet/);
  assert.ok(derived.includes("loadGraphServerBifCatalog(graphServerUrl"));
  assert.ok(derived.includes("Load saved BIF catalog"));
  assert.ok(derived.includes("BIF registry discovery is controlled by Probe Capabilities in the Sheet"));
  assert.doesNotMatch(derived, />Probe BIFs<|dispatchEvent\\(new CustomEvent\\("maestro:graph-server-metadata-refresh"/);
});

test("Sheet labels saved software metadata without implying a live identity probe", () => {
  assert.ok(sheet.includes("Server metadata profile:"));
  assert.ok(sheet.includes("version not reported"));
  assert.ok(sheet.includes("Saved metadata identifies Ontotext GraphDB."));
  assert.ok(sheet.includes("No saved capability metadata found"));
  assert.ok(sheet.includes("GraphDB-specific reasoning capabilities have not been probed."));
});

test("all rejected BIF registry entries retain their exact name and reason in downloadable Sheet diagnostics", () => {
  assert.match(sheet, /\.\.\.\(bif\.issues \?\? \[\]\)\.map\(issue => .*issue\.name.*issue\.reason/s);
  assert.ok(sheet.includes("Download diagnostics (.txt)"));
  assert.ok(sheet.includes("downloadBifCatalogDiagnostics(effectiveGraphMetadata.bif!, graphMetadataEndpoint)"));
  assert.doesNotMatch(sheet, /effectiveGraphMetadata\.bif\.issues\.slice\(0,5\)/);
});

test("metadata discovery failure uses the shared full-diagnostic error popover", () => {
  assert.ok(sheet.includes('<ErrorDetails prefix="Graph-server capability discovery" error={graphMetadataError} />'));
  assert.ok(!sheet.includes("CopyGraphMetadataErrorButton"));
  assert.ok(!sheet.includes("Copy discovery error"));
  assert.ok(!sheet.includes("<pre className="));
});

test("selected endpoint metadata must match both endpoint identity and current schema", () => {
  assert.ok(sheet.includes("selectedGraphServer?.metadata?.schemaVersion === 5 && selectedGraphServer?.metadata?.endpoint === endpoint"));
  assert.ok(sheet.includes("selectedGraphServer.metadata?.schemaVersion === 5 && selectedGraphServer.metadata?.endpoint === graphMetadataEndpoint"));
  assert.ok(sheet.includes("discoveredGraphMetadata?.endpoint === graphMetadataEndpoint"));
  assert.ok(sheet.includes("const liveGraphServerUrl = (workspace.queryTree.attributes.addr ?? \"\").split(\"@\").slice(1).join(\"@\").trim()"));
  assert.ok(sheet.includes("const graphMetadataEndpoint = liveGraphServerUrl || selectedGraphServer?.url?.trim() || \"\";"));
});

test("implemented vendor identity probes follow priority and stop at the first match", () => {
  assert.ok(metadata.indexOf("graphServerSoftware(endpoint") < metadata.indexOf("qleverSoftware(endpoint"));
  assert.ok(metadata.indexOf("qleverSoftware(endpoint") < metadata.indexOf("graphDbSoftware(endpoint"));
  assert.ok(metadata.includes("parseQleverStats"));
  assert.ok(metadata.includes("FROM <http://www.ontotext.com/SYSINFO>"));
  assert.ok(metadata.includes('PREFIX bif: <bif:>'));
  assert.ok(metadata.includes("tryVirtuosoSoftware"));
  assert.doesNotMatch(metadata, /hasVirtuosoFingerprint|if \(!unsupported\) throw error/);
  assert.match(metadata, /catch \{ return null; \}/);
  assert.ok(metadata.includes("if (!/^(?:virtuoso|qlever)$/i.test(software.product))"));
});

test("GraphDB SYSINFO DESCRIBE is a narrowly scoped RDF-negotiated proxy operation", () => {
  assert.ok(metadata.includes('query = "DESCRIBE <http://www.ontotext.com/SYSINFO> FROM <http://www.ontotext.com/SYSINFO>"'));
  assert.ok(metadata.includes("graphDbSysInfo: true"));
  assert.ok(sparqlRoute.includes("if (body?.graphDbSysInfo === true)"));
  assert.ok(sparqlRoute.includes("const expected = \"DESCRIBE <http://www.ontotext.com/SYSINFO> FROM <http://www.ontotext.com/SYSINFO>\""));
  assert.ok(sparqlRoute.includes('text/turtle, application/rdf+xml;q=0.9'));
  assert.ok(sparqlRoute.includes("GraphDB SYSINFO probe requires the exact documented DESCRIBE query."));
});

test("QLever metadata positively probes Wikibase label SERVICE capability for server-fed snippet selection", () => {
  assert.ok(metadata.includes("discoverWikibaseLabelServiceCapability"));
  assert.ok(metadata.includes("SERVICE <http://wikiba.se/ontology#label>"));
  assert.ok(metadata.includes("wikibaseLabelService"));
  assert.ok(metadata.includes("const compilerCapabilities = { ...EMPTY_COMPILER_CAPABILITIES, wikibaseLabelService }"));
});

test("graph metadata schema v5 invalidates old endpoint classifications and requires compiler capabilities", () => {
  assert.ok(metadata.includes("schemaVersion: 5"));
  assert.ok(metadata.includes("maestro-graph-server-metadata-v5"));
  assert.ok(metadata.includes("metadata.schemaVersion !== 5"));
  assert.ok(metadata.includes("compilerCapabilities: GraphServerCompilerCapabilities"));
  assert.ok(metadata.includes('"wikibaseLabelService"].every(key => typeof metadata.compilerCapabilities'));
  assert.ok(metadata.includes("metadata.compilerCapabilities"));
  assert.ok(metadata.includes("Request body: ${requestBody}"));
  assert.ok(metadata.includes("Response headers:"));
  assert.ok(metadata.includes("Response body:"));
});

test("explicit metadata refresh uses the capability-only probe pipeline", () => {
  assert.ok(metadata.includes("return probeGraphServerCapabilities(endpoint, signal, transport"));
  assert.match(metadata, /true,\s*getCachedGraphServerMetadata\(key\) \?\? undefined, undefined, false\)/);
  assert.doesNotMatch(metadata, /captureCachedGraphServerIdentityResponses/);
});

test("GraphDB SYSINFO SI_has_Revision supplies the displayed version and build", () => {
  const compiled = ts.transpileModule(identification, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const loadedModule = { exports: {} };
  new Function("module", "exports", compiled.outputText)(loadedModule, loadedModule.exports);
  const turtle = `
    <http://www.ontotext.com/SI_fingerprint> <http://www.ontotext.com/SYSINFO> "fingerprint" .
    <http://www.ontotext.com/SI_has_Revision> <http://www.ontotext.com/SYSINFO> "11.5.2+sha.8d4951b7" .
  `;
  assert.deepEqual(loadedModule.exports.parseGraphDbSysInfo(turtle), {
    product: "GraphDB", version: "11.5.2", buildDate: "", build: "sha.8d4951b7",
  });
});

test("FCT requests extract the endpoint and attach its cached GraphDB compiler profile", () => {
  assert.ok(clientCache.includes("const address = /<query\\b[^>]*\\baddr\\s*=\\s*([\"'])(.*?)\\1/i.exec(queryXml)?.[2]"));
  assert.ok(clientCache.includes("getCachedGraphServerCompilerProfile(endpoint)"));
  assert.ok(clientCache.includes('requestHeaders.set("x-maestro-graph-server-profile", JSON.stringify(profile))'));
  assert.ok(clientCache.includes("graph-profile=${headers.get(\"x-maestro-graph-server-profile\")"));
  assert.ok(fctRoute.includes('request.headers.get("x-maestro-graph-server-profile")'));
  assert.ok(fctRoute.includes("serverProfile.endpoint !== serverAddress"));
});

test("generic upstream diagnostics do not identify every endpoint as Virtuoso", () => {
  assert.ok(upstream.includes("${phase}: Graph server HTTP"));
  assert.doesNotMatch(upstream, /Virtuoso HTTP/);
  assert.ok(fctRoute.includes("Invalid SPARQL Results JSON returned by graph server"));
  assert.ok(fctRoute.includes("No usable result set delivered by graph server"));
});

test("QLever stats parser requires its server schema and preserves an unavailable version as unknown", () => {
  const compiled = ts.transpileModule(identification, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const loadedModule = { exports: {} };
  new Function("module", "exports", compiled.outputText)(loadedModule, loadedModule.exports);
  const parse = loadedModule.exports.parseQleverStats;
  const valid = { "version-server":"0.6.0", "git-hash-server":"abc1234", "name-index":"wikidata", "num-permutations":6 };
  assert.deepEqual(parse(JSON.stringify(valid)), { product:"QLever", version:"0.6.0", buildDate:"", build:"abc1234" });
  assert.deepEqual(parse(JSON.stringify({ ...valid, "version-server":"Project version not set" })), { product:"QLever", version:null, buildDate:"", build:"abc1234" });
  assert.deepEqual(parse(JSON.stringify({ "git-hash-server":"abc1234", "name-index":"wikidata", "num-permutations":6 })), { product:"QLever", version:null, buildDate:"", build:"abc1234" });
  assert.deepEqual(parse(JSON.stringify({ ...valid, "version-server":"not-a-version" })), { product:"QLever", version:null, buildDate:"", build:"abc1234" });
  assert.equal(parse('{"error":"not qlever"}'), null);
});

test("QLever stats transport is bounded, unauthenticated, and does not follow redirects", () => {
  assert.ok(metadata.includes("qleverStats: true"));
  assert.ok(sparqlRoute.includes('statsUrl.searchParams.set("cmd", "stats")'));
  assert.ok(sparqlRoute.includes('redirect:"manual"'));
  assert.ok(sparqlRoute.includes("64 * 1024"));
  assert.ok(sparqlRoute.includes('method:"GET"'));
  const probe = sparqlRoute.slice(sparqlRoute.indexOf("if (body?.qleverStats === true)"), sparqlRoute.indexOf("// Generic read-only SPARQL transport."));
  assert.doesNotMatch(probe, /Authorization/i);
  assert.ok(probe.includes("checkGraphServerDestination"));
  assert.ok(probe.includes("withGraphServerSlot"));
  assert.ok(probe.includes("statsUrl.username"));
  assert.ok(probe.includes("access_token"));
});

test("graph-server priority table puts Blazegraph and GraphDB last and documents pending evidence", () => {
  const docs = fs.readFileSync("docs/graph-server-brand-identification.md", "utf8");
  assert.match(docs, /Virtuoso \| 221/);
  assert.match(docs, /QLever \| 3/);
  assert.match(docs, /Blazegraph \| — \| —/);
  assert.match(docs, /GraphDB \| — \| —/);
  assert.match(docs, /not implemented/);
  assert.match(docs, /Stop rule/);
});
