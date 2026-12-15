/* Optional Node behavioral regression tests; no Next.js server or remote store.
 * Run from project root: node tests/maestro-autocomplete-priority.mjs
 * Requires the project's regular TypeScript devDependency. */
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadTs(path, dependencies = {}) {
  const output = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const module = { exports };
  const scope = { console, URL, Headers, DOMException, AbortController, AbortSignal, setTimeout, clearTimeout };
  const fn = vm.runInNewContext(`(function(exports,require,module){${output}\n})`, scope, { filename: path });
  fn(exports, (name) => {
    if (!(name in dependencies)) throw new Error(`Unexpected test import ${name}`);
    return dependencies[name];
  }, module);
  return module.exports;
}

const sourceUriPolicy = loadTs("src/lib/root-uri-policy.ts");
const virtuosoProfile = {
  endpoint: "https://example.net/sparql",
  software: { product: "Virtuoso", version: "07.20.3230" },
  capabilities: { iriRank: true, bifContains: true, bifVector: true, bifSearchExcerpt: true,
    inferenceRuleSets: [], sameAsValues: [], ifpValues: [], spongerModes: [], spongerOnModes: [], customInferenceRuleSets: false },
};
const query = loadTs("src/lib/uri-autocomplete-query.ts", {
  "@/lib/root-uri-policy": sourceUriPolicy,
  "@/lib/uri-autocomplete-settings": { readUriAutocompleteSettings: () => ({ limit: 10, timeoutSeconds: 5 }) },
  "@/lib/virtuoso-full-text": loadTs("src/lib/virtuoso-full-text.ts"),
  "@/lib/graph-server-compiler-profile-cache": { getCachedGraphServerCompilerProfile: endpoint => endpoint === virtuosoProfile.endpoint ? virtuosoProfile : null },
  "@/lib/sparql-builder": {
    createSparqlBuilder: profile => ({
      brand: profile?.software?.product === "Virtuoso" ? "virtuoso" : "unknown",
      buildTextSearch: (text, value) => {
        const tokens = text.match(/[\\p{L}\\p{N}_]+/gu) ?? [];
        const virtuoso = Boolean(profile?.capabilities?.bifContains && profile?.capabilities?.bifVector && profile?.capabilities?.bifSearchExcerpt);
        return virtuoso
          ? { kind: "virtuoso", searchText: text, tokens, excerpt: { kind: "virtuoso-search-excerpt", value } }
          : { kind: "portable", tokens, excerpt: { kind: "plain-string", value } };
      },
      buildResourceRank: () => ({ kind: profile?.capabilities?.iriRank ? "virtuoso-long-iri-rank" : "lexical-string" }),
    }),
  },
});
const addr = "http://example.net/people@https://example.net/sparql";
const q = query.createRootUriAutocompleteQuery("York", addr, {limit: 10,timeoutSeconds:5});
assert.match(q, /FILTER\(LCASE\(STR\(\?matchedLabel\)\) = "york"\)/);
assert.match(q, /GRAPH <http:\/\/example.net\/people>/);
assert.match(q, /SAMPLE\(\?matchedLabel\) AS \?label/);
assert.match(q, /GROUP BY \?uri/);
assert.match(q, /LIMIT 10[\s\S]*OPTIONAL/);
assert.match(q, /<LONG::IRI_RANK>/);
assert.match(q, /\?matchedLabel bif:contains/);
assert.match(q, /FILTER NOT EXISTS/);
assert.match(q, /subClassOf>\+/);
assert.doesNotMatch(q, /WATER\*/i);
assert.doesNotMatch(q, /CONTAINS\(LCASE/);
assert.equal(query.createRootUriAutocompleteQuery("https://example.org",addr,{limit:10,timeoutSeconds:5}),null);
assert.equal(query.createRootUriAutocompleteQuery("http:",addr,{limit:10,timeoutSeconds:5}),null);
assert.match(query.createRootUriAutocompleteQuery("A",addr,{limit:5,timeoutSeconds:5}), /LIMIT 5[\s\S]*OPTIONAL/);
for (const draft of ["Ford", "Tim"]) {
  const dbpedia = query.createRootUriAutocompleteQuery(draft, "$ALL$@https://dbpedia.org/sparql", {limit:10,timeoutSeconds:15});
  assert.match(dbpedia, /CONTAINS\(LCASE\(STR\(\?matchedLabel\)\)/);
  assert.doesNotMatch(dbpedia, /bif:contains|LONG::IRI_RANK/);
  assert.match(dbpedia, /ORDER BY ASC\(STR\(\?uri\)\)/);
  assert.doesNotMatch(dbpedia, /GRAPH <\$ALL\$>/);
  assert.ok(dbpedia.length <= 4000);
}
assert.ok(q.length <= 4000, "Merged autocomplete must satisfy bounded priority limit");
assert.match(q, /^(?:PREFIX\s+[^\n]+\n)*SELECT \?uri \?label \?type WHERE \{/i);
// Resource ranking/limit MUST appear before optional type/class enrichment.
assert.ok(q.indexOf('LIMIT 10') < q.indexOf('OPTIONAL'));
assert.match(q, /\?matchedPredicate IN \(\<http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#label\>\)/);
console.log("PASS metadata-gated Virtuoso autocomplete and portable SPARQL 1.1 fallback, top-N resources before single-query class enrichment");

const calls = [];
let unlock;
const firstSlot = new Promise(resolve => { unlock = resolve; });
const scheduler = loadTs("src/lib/graph-server-query-scheduler.ts", {
  "./maestro-proxy-client-preferences": {
    currentProxyClient: () => "test-client",
    getProxyClientPreferences: () => ({ lightPerServer: 1, heavyPerServer: 1 }),
  },
  "./proxy-query-events": { proxyQueuePositionNotifier: () => undefined },
});
assert.equal(scheduler.classifyMaestroRequest("/proxy/api/sparql",new Headers(),'{"requestClass":"autocomplete"}'),"autocomplete");
assert.equal(scheduler.weightMaestroQuery("SELECT DISTINCT ?uri ?label", "autocomplete"),"light");
const hold = scheduler.scheduleMaestroQuery("https://example.net/sparql","interactive",undefined,async()=>{
  calls.push("running"); await firstSlot;
},"light");
const slow = scheduler.scheduleMaestroQuery("https://example.net/sparql","facet",undefined,async()=>{ calls.push("facet"); },"light");
const auto = scheduler.scheduleMaestroQuery("https://example.net/sparql","autocomplete",undefined,async()=>{ calls.push("autocomplete"); },"light");
assert.deepEqual(calls,["running"]);
unlock();
await Promise.all([hold,slow,auto]);
assert.deepEqual(calls,["running","autocomplete","facet"]);
console.log("PASS autocomplete dispatch jumps ahead of earlier queued facet queries");

const startupCalls = [];
let unlockStartup;
const startupHold = new Promise(resolve => { unlockStartup = resolve; });
const firstInteractive = scheduler.scheduleMaestroQuery("https://startup.example/sparql","interactive",undefined,async()=>{
  startupCalls.push("interactive-running"); await startupHold;
},"light");
const queuedFacet = scheduler.scheduleMaestroQuery("https://startup.example/sparql","facet",undefined,async()=>{startupCalls.push("facet");},"light");
const restoredView = scheduler.scheduleMaestroQuery("https://startup.example/sparql","restored-view",undefined,async()=>{startupCalls.push("restored-view");},"light");
assert.deepEqual(startupCalls,["interactive-running"]);
unlockStartup();
await Promise.all([firstInteractive,queuedFacet,restoredView]);
assert.deepEqual(startupCalls,["interactive-running","restored-view","facet"]);
assert.match(fs.readFileSync("src/lib/client-query-cache.ts","utf8"),/x-maestro-view-tab[\s\S]*x-maestro-query-priority.*restored-view/);
console.log("PASS saved View-tab requests enter the foreground browser lane and highest-priority server queue");
