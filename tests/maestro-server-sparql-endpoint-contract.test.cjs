const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

test("SPARQL, FCT, QLever identity and health probes share one endpoint transaction owner", () => {
  const sparql = read("src/app/proxy/api/sparql/route.ts");
  const fct = read("src/app/proxy/api/fct/route.ts");
  const health = read("src/lib/sparql-health-probe.ts");
  const shared = read("src/lib/server-sparql-endpoint.ts");
  const cooldown = read("src/lib/endpoint-cooldown.ts");
  const readDispatcher = read("src/lib/virtuoso-read-transport.ts");

  assert.match(sparql, /executeGraphServerSparql/);
  assert.match(sparql, /qleverProbe/);
  assert.doesNotMatch(sparql, /fetchVirtuosoRead|restrictedRead\(/);
  assert.match(fct, /executeGraphServerSparql/);
  assert.doesNotMatch(fct, /fetchVirtuosoRead|predicateAnalyticsEndpointWithTimeout|searchParams\.set\(["']timeout/);
  assert.match(health, /executeGraphServerSparql/);
  assert.doesNotMatch(health, /restrictedRead\(/);

  assert.ok(shared.includes("buildGraphServerRequestUrl(input.endpoint, input.urlParameterTimeoutMs, input.urlParameterOverrides)"));
  assert.match(shared, /checkGraphServerDestination/);
  assert.match(shared, /withGraphServerSlot/);
  assert.match(shared, /traceVirtuosoDispatch/);
  assert.match(shared, /withUpstreamTransport/);
  assert.match(shared, /endpointCooldownResponse/);
  assert.match(shared, /recordEndpointRead/);
  assert.match(shared, /withVirtuosoReadDispatcher/);
  assert.match(shared, /fetcher\(url, withVirtuosoReadDispatcher\(init\)\)/);
  assert.ok(!cooldown.includes("fetch(") && !cooldown.includes("transport("));
  assert.ok(!readDispatcher.includes("fetch("));
  assert.ok(fct.includes("urlParameterTimeoutMs: urlParameterTimeoutMs ?? headerTimeoutMs"));
  assert.ok(sparql.includes("urlParameterTimeoutMs: configuredTimeoutMs"));
});

test("URL parameters are derived from hydrated RDF declarations rather than route-specific mappings", () => {
  const metadata = read("src/lib/personal-sparql.ts");
  const virtuoso = read("graph/graphs/virtuoso-url-parameters.ttl");
  const qlever = read("graph/graphs/wikidata-scholarly-url-parameters.ttl");
  const builders = read("graph/builder/url/builder.ttl");

  assert.match(metadata, /dest === GRAPH\.GRAPHS \|\| dest === "builder"/);
  assert.match(metadata, /file === "url\/builder\.ttl"/);
  assert.match(metadata, /maestro:urlParameterBuilder|urlParameterBuilder/);
  assert.match(metadata, /buildGraphServerRequestUrl/);
  assert.match(virtuoso, /maestro:source <urn:maestro:component:sheet:timeouts>/);
  assert.match(virtuoso, /unit:MilliSEC/);
  assert.match(qlever, /WikidataScholarlyTimeout/);
  assert.match(builders, /icu:formatter icu:NumberFormat/);
  assert.match(builders, /icu:unit "second"/);
});
