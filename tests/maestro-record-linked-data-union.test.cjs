const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

test("Record performs bounded Linked Data lookup only when opted in and unions RDF-term sources", () => {
  const route = read("src/app/proxy/api/sparql/route.ts");
  const helper = read("src/lib/linked-data-description.ts");
  assert.match(route, /termType === "uri" && includeLinkedData === true[\s\S]*?fetchLinkedDataDescription\(iri as string, request\.signal\)/);
  assert.match(route, /includeLinkedData !== undefined && typeof includeLinkedData !== "boolean"/);
  assert.match(route, /addTriple\(subject as RecordBinding\s*,\s*predicate as RecordBinding\s*,\s*object as RecordBinding\s*,\s*"graph-server"\)/);
  assert.match(route, /addTriple\(linkedTerm\(triple\.subject\),linkedTerm\(triple\.predicate\),linkedTerm\(triple\.object\),"linked-data"\)/);
  assert.match(route, /existing\.sources\.add\(source\)/);
  assert.match(route, /const localBindings = graphServerError \? \[\] : parsed\?\.results\.bindings/);
  assert.match(route, /const linkedDataPromise: Promise<LinkedDataDescription> = termType === "uri" && includeLinkedData === true/);
  assert.match(route, /graphServer:\{status:graphServerError \? "failed" : partialUpstream \? "partial" : "complete"/);
  assert.match(helper, /redirect: "manual"/);
  assert.match(helper, /await checkGraphServerDestination\(url\)/);
  assert.match(helper, /MAX_REDIRECTS = 5/);
  assert.match(helper, /MAX_DOCUMENT_BYTES = 1_000_000/);
  assert.match(helper, /application\/ld\+json/);
});

test("Record loader retains per-triple provenance and deduplicates source sets", () => {
  const route = read("src/app/proxy/api/sparql/route.ts");
  const loader = read("src/canvas/controllers/record-description-loader.ts");
  const controller = read("src/canvas/controllers/record-session-controller.tsx");
  const importer = read("src/lib/linked-data-import.ts");
  const types = read("src/lib/bnode/index.ts");
  assert.match(types, /sources\?: string\[\]/);
  assert.match(loader, /includeLinkedData: request\.includeLinkedData === true/);
  assert.match(loader, /binding\.source\?\.value/);
  assert.match(loader, /sources: sources\.length \? sources : \["graph-server"\]/);
  assert.match(loader, /new Set\(\[\.\.\.\(previous\.sources/);
  assert.match(loader, /<fct:row sources=/);
  assert.match(loader, /const linkedDataXml = data\.linkedData/);
  assert.match(loader, /const graphServerXml = data\.graphServer/);
  assert.match(loader, /linkedData: data\.linkedData/);
  assert.match(loader, /selectPersonal\(personalQuery, personal, signal, "RecordLinkedDataCategories"\)/);
  assert.match(loader, /data\.categoryProperties\?\.outgoing/);
  assert.match(controller, /persistLinkedDataRecordImport\(selectedUri, disjointTriples, request\.signal\)/);
  assert.match(route, /triple\.sources\.has\("linked-data"\) && !triple\.sources\.has\("graph-server"\)/);
  assert.match(route, /linkedDataImportTriples/);
  assert.match(controller, /data\.linkedDataImportTriples/);
  assert.match(importer, /linkedDataRecordGraphIri/);
  assert.match(importer, /DROP SILENT GRAPH/);
  assert.match(importer, /prov#wasDerivedFrom/);
});
