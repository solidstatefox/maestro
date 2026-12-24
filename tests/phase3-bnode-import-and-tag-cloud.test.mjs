import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const project = path.resolve(import.meta.dirname, '..');
const source = (name) => fs.readFileSync(path.join(project, name), 'utf8');

test('Record controller imports unanchored blank-node query from its actual DOM facade', () => {
  const controller = source('src/canvas/utils/workspace-controller.tsx');
  const facade = source('src/lib/bnode-dom.ts');
  const implementation = source('src/lib/bnode/dom.ts');
  assert.match(facade, /export \* from ["']\.\/bnode\/dom["']/);
  assert.match(implementation, /export function unanchoredBlankNodeRecordQuery\(/);
  assert.match(controller, /import \{[^\n]*unanchoredBlankNodeRecordQuery[^\n]*\} from ["']@\/lib\/bnode-dom["']/);
  assert.doesNotMatch(controller, /import \{[^\n]*unanchoredBlankNodeRecordQuery[^\n]*\} from ["']@\/lib\/bnode["']/);
});

test('Tag Cloud co-occurrence results augment stable facet tags instead of replacing them', () => {
  const cloud = source('src/canvas/left/personal-tag-cloud.tsx');
  assert.match(cloud, /distinctFacetValues\(\[\s*\.\.\.values,\s*\.\.\.\(cooccurring \?\? \[\]\)/);
  assert.match(cloud, /\[cooccurring, values\]/);
  assert.doesNotMatch(cloud, /cooccurring && cooccurring\.length > 0 \? cooccurring : values/);
});

test('Blank-node XState gate permits same-key reload after failure or a prior candidate result', () => {
  const lifecycle = source('src/lib/bnode/lifecycle.ts');
  assert.match(lifecycle, /failed:\s*\{\s*on:\s*\{\s*LOAD:\s*\{\s*guard:\s*"sameKey",\s*target:\s*"loading"/);
  assert.match(lifecycle, /ready:\s*\{\s*on:\s*\{\s*LOAD:\s*\{\s*guard:\s*"sameKey",\s*target:\s*"loading"/);
  assert.doesNotMatch(lifecycle, /ambiguous:\s*\{/);
  assert.match(lifecycle, /termType === "bnode"/);
});

test('Tag Cloud delegates co-occurrence query construction to the shared FCT query API', () => {
  const provider = source('graph/shacl-policies/tag-cloud/provider.ttl');
  const queryApi = source('src/lib/fct-query-api.ts');
  const bridge = source('src/lib/maestro-provider-dom.ts');
  const derived = source('src/lib/fct-query-derived.ts');
  assert.match(provider, /api\.createCooccurringQuery\(queryText, root\.dataset\.property \|\| "", root\.dataset\.nodeId \|\| "", signal\)/);
  assert.doesNotMatch(provider, /<xsl:template match="\/tag-cloud-query">/);
  assert.doesNotMatch(provider, /encode-for-uri\(\$property\)|tag-cloud-projection-|query-copy/);
  assert.match(queryApi, /createCooccurringPropertyWidgetQuery/);
  assert.match(bridge, /createCooccurringQuery: \(queryXml, propertyUri, selectedNodeId, signal\)/);
  assert.match(bridge, /parseFctAuthoringTree\(queryXml\)/);
  assert.match(bridge, /createCooccurringPropertyWidgetQuery\(sourceTree, propertyUri, selectedNodeId\)/);
  assert.match(derived, /const projectionIdentity = nextFctQueryId\(data\)/);
  assert.match(derived, /id: projectionIdentity\.id/);
  assert.match(derived, /ctr: projectionIdentity\.ctr/);
});

test('Calendar date validation and normalization emit balanced SPARQL grouping', () => {
  const calendar = source('graph/shacl-policies/calendar/provider.ttl');
  assert.match(calendar, /BIND \(isLiteral\(<\\/xsl:text>/);
  const usExpression = calendar.match(/<xsl:variable name="us-expression">([\\s\\S]*?)<\\/xsl:variable>/)?.[1] ?? '';
  assert.match(usExpression, /"\\$3-\\$1-\\$2"\\)\\)\\)<\\/xsl:text>/);
  assert.doesNotMatch(usExpression, /"\\$3-\\$1-\\$2"\\)\\)\\)\\)<\\/xsl:text>/);
  assert.match(calendar, /SUBSTR\(<\\/xsl:text>[\\s\\S]*?1, 10\)\)\)\)\)<\\/xsl:text>/);
});
