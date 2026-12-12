const fs = require("node:fs");
const test = require("node:test");
const assert = require("node:assert/strict");
const sheet = fs.readFileSync("src/canvas/sheet/settings-pane.tsx", "utf8");
const metadata = fs.readFileSync("src/lib/server-metadata.ts", "utf8");
const authority = fs.readFileSync("src/lib/app-lifecycle/actor-query-authority.ts", "utf8");
const discovery = fs.readFileSync("src/lib/app-lifecycle/view-discovery.ts", "utf8");
const cache = fs.readFileSync("src/lib/client-query-cache.ts", "utf8");
const sparqlRoute = fs.readFileSync("src/app/proxy/api/sparql/route.ts", "utf8");
const workspace = fs.readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");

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
  assert.ok(sheet.includes("GraphDB-specific reasoning capabilities have not been probed."));
});

test("all rejected BIF registry entries retain their exact name and reason in Sheet diagnostics", () => {
  assert.ok(sheet.includes("effectiveGraphMetadata.bif.issues.map((issue,index)"));
  assert.ok(sheet.includes("{issue.name ? <code>{issue.name}</code> : \"Registry batch\"} — {issue.reason}"));
  assert.ok(!sheet.includes("effectiveGraphMetadata.bif.issues.slice(0,5)"));
});

test("metadata discovery failure uses the shared full-diagnostic error popover", () => {
  assert.ok(sheet.includes('<ErrorDetails prefix="Graph-server capability discovery" error={graphMetadataError} />'));
  assert.ok(!sheet.includes("CopyGraphMetadataErrorButton"));
  assert.ok(!sheet.includes("Copy discovery error"));
  assert.ok(!sheet.includes("<pre className="));
});

test("selected endpoint metadata must match both endpoint identity and current schema", () => {
  assert.ok(sheet.includes("selectedGraphServer?.metadata?.schemaVersion === 4 && selectedGraphServer?.metadata?.endpoint === endpoint"));
  assert.ok(sheet.includes("selectedGraphServer.metadata?.schemaVersion === 4 && selectedGraphServer.metadata?.endpoint === graphMetadataEndpoint"));
  assert.ok(sheet.includes("discoveredGraphMetadata?.endpoint === graphMetadataEndpoint"));
  assert.ok(sheet.includes("const liveGraphServerUrl = (workspace.queryTree.attributes.addr ?? \"\").split(\"@\").slice(1).join(\"@\").trim()"));
  assert.ok(sheet.includes("const graphMetadataEndpoint = liveGraphServerUrl || selectedGraphServer?.url?.trim() || \"\";"));
});

test("unknown software identity probes GraphDB SYSINFO before portable generic fallback", () => {
  assert.ok(metadata.includes("graphDbSoftware(endpoint"));
  assert.ok(metadata.includes("FROM <http://www.ontotext.com/SYSINFO>"));
  assert.ok(metadata.includes('if (!/virtuoso/i.test(software.product))'));
  assert.ok(metadata.includes('software = graphDb?.software ?? { product: "Generic SPARQL Server"'));
  assert.ok(metadata.includes("hasVirtuosoFingerprint"));
  assert.ok(metadata.includes("const unsupported = hasUpstreamSparqlResponse(error) && !hasVirtuosoFingerprint"));
});

test("GraphDB SYSINFO DESCRIBE is a narrowly scoped RDF-negotiated proxy operation", () => {
  assert.ok(metadata.includes('query = "DESCRIBE <http://www.ontotext.com/SYSINFO> FROM <http://www.ontotext.com/SYSINFO>"'));
  assert.ok(metadata.includes("graphDbSysInfo: true"));
  assert.ok(sparqlRoute.includes("if (body?.graphDbSysInfo === true)"));
  assert.ok(sparqlRoute.includes("const expected = \"DESCRIBE <http://www.ontotext.com/SYSINFO> FROM <http://www.ontotext.com/SYSINFO>\""));
  assert.ok(sparqlRoute.includes('text/turtle, application/rdf+xml;q=0.9'));
  assert.ok(sparqlRoute.includes("GraphDB SYSINFO probe requires the exact documented DESCRIBE query."));
});

test("graph metadata schema v4 invalidates old endpoint classifications and requires compiler capabilities", () => {
  assert.ok(metadata.includes("schemaVersion: 4"));
  assert.ok(metadata.includes("maestro-graph-server-metadata-v4"));
  assert.ok(metadata.includes("metadata.schemaVersion !== 4"));
  assert.ok(metadata.includes("compilerCapabilities: GraphServerCompilerCapabilities"));
  assert.ok(metadata.includes("metadata.compilerCapabilities"));
  assert.ok(metadata.includes("Request body: ${requestBody}"));
  assert.ok(metadata.includes("Response headers:"));
  assert.ok(metadata.includes("Response body:"));
});
