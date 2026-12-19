import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('only Wikidata Graph Servers override their editor URL, with independent Hydra query mappings', () => {
  const editors = read('graph/graphs/graphserver-editors.ttl');
  const manifest = JSON.parse(read('graph/manifest.json'));

  assert.equal(manifest['graphserver-editors.ttl'], 'graphs');
  assert.equal((editors.match(/maestro:sparqlEditor </g) ?? []).length, 2);
  assert.match(editors, /featured#wikidata>\s+maestro:sparqlEditor <https:\/\/query-next\.wikidata\.org\/>/);
  assert.match(editors, /featured#wikidata-scholarly>\s+maestro:sparqlEditor <https:\/\/query-scholarly-next\.wikidata\.org\/>/);
  assert.match(editors, /hydra:template "https:\/\/query-next\.wikidata\.org\/\{\?query\}"/);
  assert.match(editors, /hydra:template "https:\/\/query-scholarly-next\.wikidata\.org\/\{\?query\}"/);
  assert.equal((editors.match(/hydra:variable "query"/g) ?? []).length, 2);
  assert.equal((editors.match(/hydra:property maestro:sparqlQuery/g) ?? []).length, 2);
  assert.doesNotMatch(editors, /hydra:variable "timeout"/);
});
