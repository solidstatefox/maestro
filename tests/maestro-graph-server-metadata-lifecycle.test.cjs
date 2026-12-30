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
const authority = fs.readFileSync("src/lib/app-lifecycle/actor-query-authority.ts", "utf8");
const discovery = fs.readFileSync("src/lib/app-lifecycle/view-discovery.ts", "utf8");
const cache = fs.readFileSync("src/lib/client-query-cache.ts", "utf8");
const sparqlRoute = fs.readFileSync("src/app/proxy/api/sparql/route.ts", "utf8");
const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");

test("Virtuoso BIF registry discovery is opt-in and starts only from the Probe BIFs control", () => {
  const derived = fs.readFileSync("src/canvas/left/derived-facet-button.tsx", "utf8");
  assert.match(metadata, /checkpoint => storeGraphServerMetadata\(checkpoint, requestSignal, scope, true\), false\)/);
  assert.match(metadata, /if \(!includeBifCatalog\)\s*\{/);
  assert.match(metadata, /true, metadata\)/);
  assert.ok(metadata.includes("let reasoning: GraphServerReasoningCapabilities = baseMetadata?.reasoning"));
  assert.ok(metadata.includes("let compilerCapabilities: GraphServerCompilerCapabilities = baseMetadata?.compilerCapabilities"));
  assert.ok(derived.includes('setBifProbeRequested(true)'));
  assert.ok(derived.includes('>Probe BIFs</Button>'));
  assert.doesNotMatch(derived, /if \(!open \|\| !graphServerUrl \|\| graphServer\?\.metadata\?\.bif\.complete\) return/);
});

test("metadata hydration short-circuits cache hits and optional Virtuoso capabilities require the Sheet button", () => {
  assert.doesNotMatch(metadata, /captureCachedGraphServerIdentityResponses/);
  assert.match(metadata, /complete: false, inferenceRuleSets: \[\]/);
  assert.match(metadata, /discoverGraphServerCompilerCapabilities\(endpoint, signal, transport, requestTimeoutMs\)/);
  assert.match(metadata, /probeGraphServerOptionalCapabilities/);
  assert.match(metadata, /discoverGraphServerReasoningCapabilities\(key, signal, transport\)/);
  assert.match(sheet, /Probe Capabilities/);
  assert.match(sheet, /runOptionalCapabilityProbe/);
  assert.match(sheet, /!reasoningCapabilities\.complete/);
});

test("Settings metadata discovery runs inside an independent XState actor with explicit workspace identity", () => {
  assert.ok(sheet.includes('createMaestroViewDiscoveryController<GraphServerMetadata>("maestro-graph-server-metadata", "graph-server-metadata")'));
  assert.ok(sheet.includes("graphMetadataActor.discover(discoveryKey, async signal"));
  assert.ok(sheet.includes('headers.set("X-Maestro-Workspace-Id", workspace.queryWorkspaceId)'));
  assert.ok(sheet.includes("loadGraphServerMetadata(endpoint, signal, transport"));
  assert.ok(discovery.includes("runActorQuery(owner, signal, owned => input.execute(owned, input.operationClockId)"));
  assert.ok(authority.includes('"graph-server-metadata"'));
  assert.ok(cache.includes('queryWorkspaces.get(id)'));
  assert.ok(cache.includes('"graph-server-metadata"].includes(query.actorOwner)'));
  assert.ok(workspace.includes("registerMaestroQueryWorkspace(queryWorkspaceId, queryViewController)"));
  assert.ok(workspace.includes("    queryWorkspaceId,\n    foregroundCoordinator: queryViewController,"));
});

test("Sheet shows identified server version/build and does not mislabel GraphDB as Virtuoso", () => {
  assert.ok(sheet.includes("Identified graph server:"));
  assert.ok(sheet.includes("version not reported"));
  assert.ok(sheet.includes("Ontotext GraphDB was identified."));
  assert.ok(sheet.includes("Identified QLever from server stats"));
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

test("unchanged explicit metadata refresh still repairs the durable IndexedDB cache", () => {
  assert.ok(metadata.includes("if(previous?.responseDigest===refreshed.responseDigest)"));
  assert.ok(metadata.includes("await storeGraphServerMetadata(refreshed, signal, scope, false)"));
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
