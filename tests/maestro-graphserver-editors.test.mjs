import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('only Wikidata Graph Servers override their editor URL, with independent Hydra query mappings', () => {
  const editors = read('graph/graphs/graphserver-editors.ttl');
  const manifest = JSON.parse(read('graph/manifest.json'));
  const endpointParameters = read('graph/graphs/virtuoso-url-parameters.ttl');
  const personalSparql = read('src/lib/personal-sparql.ts');
  const graphServers = read('src/canvas/controllers/graph-servers.ts');

  assert.equal(manifest['graphs/graphserver-editors.ttl'], 'graphs');
  assert.equal((editors.match(/maestro:sparqlEditor </g) ?? []).length, 2);
  assert.match(editors, /featured#wikidata>\s+maestro:sparqlEditor <https:\/\/query-next\.wikidata\.org\/>/);
  assert.match(editors, /featured#wikidata-scholarly>\s+maestro:sparqlEditor <https:\/\/query-scholarly-next\.wikidata\.org\/>/);
  assert.match(editors, /hydra:template "https:\/\/query-next\.wikidata\.org\/\{\?query\}"/);
  assert.match(editors, /hydra:template "https:\/\/query-scholarly-next\.wikidata\.org\/\{\?query\}"/);
  assert.match(editors, /maestro:defaultSparqlEndpointProfile\\s+hydra:search/);
  assert.match(editors, /hydra:template "\\{endpoint\\}\\{\\?default-graph-uri,query\\}"/);
  assert.match(editors, /hydra:property sd:defaultGraph/);
  assert.match(editors, /maestro:defaultSparqlEditorProfile\\s+hydra:search/);
  assert.match(editors, /hydra:template "\\{editor\\}\\{\\?qtxt\\}"/);
  assert.match(editors, /hydra:variable "qtxt"/);
  assert.equal((editors.match(/hydra:variable "query"/g) ?? []).length, 3);
  assert.equal((editors.match(/hydra:property maestro:sparqlQuery/g) ?? []).length, 4);
  assert.doesNotMatch(editors, /hydra:variable "timeout"/);

  assert.match(endpointParameters, /uriburner-search[\\s\\S]*?\\{\\?timeout,default-graph-uri,query\\}/);
  assert.match(endpointParameters, /isric-search[\\s\\S]*?\\{\\?timeout,maxrows,debug,format,default-graph-uri,query\\}/);
  assert.match(endpointParameters, /hydra:variable "query"[\\s\\S]*?hydra:property maestro:sparqlQuery/);
  assert.doesNotMatch(endpointParameters, /isric-qtxt-mapping/);

  assert.match(personalSparql, /defaultEndpointSearch/);
  assert.match(personalSparql, /defaultEditorSearch/);
  assert.match(personalSparql, /editorUrlParameters/);
  assert.match(graphServers, /withDefaultHydraParameters/);
});
