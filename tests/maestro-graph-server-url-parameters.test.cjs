const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const read = file => fs.readFileSync(path.join(process.cwd(), file), "utf8");

test("Hydra request parameters do not make the active graph server appear unselected", () => {
  const module = { exports: {} };
  const js = ts.transpileModule(read("src/lib/graph-server-health.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", js)(() => ({}), module, module.exports);
  const matches = module.exports.graphServerUrlMatches;
  assert.equal(matches("https://query-next.wikidata.org/sparql", "https://query-next.wikidata.org/sparql?timeout=60s"), true);
  assert.equal(matches("https://query-next.wikidata.org/sparql", "https://query-scholarly-next.wikidata.org/sparql?timeout=60s"), false);
  assert.equal(matches("https://example.org/sparql?default-graph-uri=https%3A%2F%2Fexample.org%2Fg", "https://example.org/sparql?default-graph-uri=https%3A%2F%2Fexample.org%2Fg&timeout=60s"), true);
  assert.equal(matches("https://example.org/sparql?default-graph-uri=https%3A%2F%2Fexample.org%2Fg", "https://example.org/sparql?default-graph-uri=https%3A%2F%2Fother.example%2Fg&timeout=60s"), false);
});

test("Hydra parameter definitions and values round-trip inside the IndexedDB graph-server directory", () => {
  const module = { exports: {} };
  const js = ts.transpileModule(read("src/lib/graph-server-directory.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("require", "module", "exports", js)((name) => {
    if (name === "@/lib/maestro-storage") return {
      initializeMaestroStorage: async () => {}, maestroStorageGet: () => null,
      maestroStorageGetPersistent: async () => null, maestroStorageSet: () => {},
      maestroStorageSetPersistent: async () => {},
    };
    if (name === "@/constants") return { GRAPH: {}, resolveGraph: () => "urn:test" };
    if (name === "@/lib/client-personal-sparql") return {
      personalContext: async () => ({}), selectPersonal: async () => [], updatePersonal: async () => {},
    };
    throw new Error("Unexpected import: " + name);
  }, module, module.exports);
  const settings = {
    template: "https://query-next.wikidata.org/sparql{?timeout}",
    mappings: [{ variable: "timeout", property: "gttp://example.org/parameter#timeout", required: false, defaultValue: "60s" }],
    values: { timeout: "45s" },
  };
  const directory = module.exports.parseGraphServerDirectory(JSON.stringify({
    courtesyDigest: "sha256:" + "a".repeat(64),
    groups: { Shared: [{ id: "shared:test", label: "Wikidata", url: "https://query-next.wikidata.org/sparql", group: "Shared", urlParameters: settings }] },
  }));
  assert.deepEqual(directory.groups.Shared[0].urlParameters, settings);
  assert.deepEqual(module.exports.flattenGraphServerDirectory(directory)[0].urlParameters, settings);
});

test("saved Hydra timeout is expanded onto the FCT endpoint URL before SPARQL dispatch", async () => {
  const module = { exports: {} };
  const js = ts.transpileModule(read("src/lib/graph-server-url-parameter-transport.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const stored = {
    endpoint: "https://query-next.wikidata.org/sparql",
    mappings: [{ variable: "timeout", required: false }],
    values: { timeout: "60s" },
  };
  new Function("require", "module", "exports", js)((name) => {
    if (name === "@/lib/maestro-storage") return { initializeMaestroStorage: async () => {} };
    if (name === "@/lib/graph-server-health") return { graphServerUrlMatches: (configured, actual) => {
      const base = value => { const url = new URL(value); url.search = ""; return url.toString(); };
      return base(configured) === base(actual);
    } };
    if (name === "@/lib/graph-server-directory") return {
      flattenGraphServerDirectory: () => [{ url: stored.endpoint, urlParameters: {
        template: "https://query-next.wikidata.org/sparql{?timeout}",
        mappings: [{ variable: "timeout", property: "https://schema.org/timeout", required: false, defaultValue: "60s" }],
        values: stored.values,
      } }],
      readGraphServerDirectory: () => ({ groups: { Shared: [] } }),
    };
    throw new Error("Unexpected import: " + name);
  }, module, module.exports);
  const body = JSON.stringify({ queryXml: '<query addr="$ALL$@https://query-next.wikidata.org/sparql" id="a"/>' });
  const transformed = await module.exports.applyGraphServerUrlParametersToRequestBody(body);
  const xml = JSON.parse(transformed).queryXml;
  assert.match(xml, /addr="\$ALL\$@https:\/\/query-next\.wikidata\.org\/sparql\?timeout=60s"/);
  const address = xml.match(/addr="([^"]+)"/)[1].replaceAll("&amp;", "&");
  const url = new URL(address.split("@").at(-1));
  assert.equal(url.searchParams.get("timeout"), "60s");
  // A returned FCT address may already contain the previous Hydra value.
  // It must still resolve to the base graph-server record so edits take effect.
  stored.values.timeout = "30s";
  const updated = await module.exports.applyGraphServerUrlParametersToRequestBody(transformed);
  assert.match(JSON.parse(updated).queryXml, /timeout=30s/);
  const sparqlRoute = read("src/app/proxy/api/sparql/route.ts");
  assert.match(sparqlRoute, /!new URL\(sparqlUrl\)\.searchParams\.has\("timeout"\)/);
});

test("WDQS v2 Hydra metadata documents only its official timeout URL parameter", () => {
  const main = read("graph/wikidata-url-parameters.ttl");
  const scholarly = read("graph/wikidata-scholarly-url-parameters.ttl");
  for (const [source, host, label] of [
    [main, "query-next.wikidata.org", "Wikidata"],
    [scholarly, "query-scholarly-next.wikidata.org", "Wikidata Scholarly"],
  ]) {
    assert.match(source, /a schema:EntryPoint/);
    assert.match(source, /hydra:search\s*\[/);
    assert.match(source, /a hydra:IriTemplate/);
    assert.match(source, new RegExp(host.replaceAll(".", "\\.") + "\\{\\?timeout\\}"));
    assert.match(source, /hydra:variable "timeout"/);
    assert.match(source, /hydra:required false/);
    assert.match(source, /schema:defaultValue "60s"/);
    assert.doesNotMatch(source, /hydra:variable "(?:default-graph-uri|accept|cmd)"/);
    assert.ok(source.includes(label));
  }
  const manifest = JSON.parse(read("graph/manifest.json"));
  assert.equal(manifest["wikidata-url-parameters.ttl"], "graphs");
  assert.equal(manifest["wikidata-scholarly-url-parameters.ttl"], "graphs");
});

test("QLever probe uses the documented POST content negotiation, not cmd=stats", () => {
  const route = read("src/app/proxy/api/sparql/route.ts");
  const metadata = read("src/lib/server-metadata.ts");
  const parser = read("src/lib/graph-server-identification.ts");
  assert.match(route, /body\?\.qleverProbe === true/);
  assert.match(route, /Content-Type":"application\/sparql-query"/);
  assert.match(route, /Accept:"application\/qlever-results\+json"/);
  assert.doesNotMatch(route, /searchParams\.set\("cmd",\s*"stats"\)/);
  assert.match(metadata, /qleverProbe:\s*true/);
  assert.match(metadata, /parseQleverResults/);
  assert.match(parser, /runtimeInformation/);
  assert.match(parser, /result\.selected/);
  assert.match(parser, /result\.res/);
  assert.doesNotMatch(parser, /version-server|git-hash-server/);
});

test("Sheet discovers Hydra mappings with ASK and persists endpoint-specific values", () => {
  const helper = read("src/lib/graph-server-url-parameters.ts");
  const appbar = read("src/canvas/top/appbar-pane.tsx");
  const button = read("src/canvas/top/graph-server-url-parameters-button.tsx");
  const client = read("src/lib/client-query-cache.ts");
  const transport = read("src/app/proxy/api/sparql/route.ts");
  assert.match(helper, /readBrowserSeedTriples\(GRAPH\.GRAPHS, signal\)/);
  assert.match(helper, /templateFromSeed/);
  assert.match(helper, /askPersonal\(/);
  assert.match(helper, /if \(!ask\) return null/);
  assert.match(helper, /updateGraphServerUrlParameters/);
  assert.match(helper, /readGraphServerDirectory/);
  const directory = read("src/lib/graph-server-directory.ts");
  assert.match(directory, /urlParameters/);
  assert.match(directory, /maestroStorageSetPersistent\(GRAPH_SERVER_DIRECTORY_KEY/);
  assert.match(appbar, /GraphServerUrlParametersButton endpoint=\{activeGraphServer\.url\}/);
  assert.doesNotMatch(appbar, /canUsePersonalStore && graphServerParameterEndpoint/);
  assert.match(button, /readGraphServerUrlParameterSettings\(endpoint\)/);
  assert.match(button, /if \(!settings \|\| settings\.mappings\.length === 0\) return null/);
  assert.match(button, /<Settings aria-hidden/);
  assert.match(button, /writeGraphServerUrlParameterSettings\(next\)/);
  assert.match(directory, /delete personalEntry\.urlParameters/);
  assert.match(helper, /\^\[A-Za-z\]\[A-Za-z0-9\+.-\]\*:/);
  assert.match(client, /applyGraphServerUrlParametersToRequestBody/);
  assert.match(client, /const address = \/<query/);
  assert.match(transport, /!new URL\(sparqlUrl\)\.searchParams\.has\("timeout"\)/);
});


test("Virtuoso Hydra metadata is registered and documents every endpoint extension used by Maestro", () => {
  const source = read("graph/virtuoso-url-parameters.ttl");
  for (const parameter of ["timeout", "maxrows", "debug", "format", "qtxt"]) {
    assert.match(source, new RegExp(`hydra:variable "${parameter}"`));
  }
  for (const pragma of ["input:inference", "input:same-as", "input:ifp", "input:grab-all", "input:grab-seealso"]) {
    assert.match(source, new RegExp(`rdfs:label "${pragma}"`));
  }
  assert.match(source, /featured#isric>/);
  assert.match(source, /virtuoso\.isric\.org\/sparql/);
  assert.match(source, /not URL parameters/);
  const manifest = JSON.parse(read("graph/manifest.json"));
  assert.equal(manifest["virtuoso-url-parameters.ttl"], "graphs");
});
