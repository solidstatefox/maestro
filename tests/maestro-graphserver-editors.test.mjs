import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('only Wikidata Graph Servers override their editor URL, with independent Hydra query mappings', () => {
  const editors = read('graph/graphs/graphserver-editors.ttl');
  const manifest = JSON.parse(read('graph/manifest.json'));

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
  assert.equal((editors.match(/hydra:property maestro:sparqlQuery/g) ?? []).length, 3);
  assert.doesNotMatch(editors, /hydra:variable "timeout"/);
});
