import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Perspective ontology expansion is shared by exact query class scope and personal session', () => {
  const source = read('src/lib/client-personal-perspectives.ts');
  assert.equal((source.match(/"accepted-perspective-classes"/g) ?? []).length, 2,
    'catalog and record-matched discovery must use the same policy-registry bucket');
  assert.match(source, /import \{ canonicalQueryIdentityXml \} from "@\/lib\/query-identity"/);
  assert.equal((source.match(/canonicalQueryIdentityXml\(queryXml\)/g) ?? []).length, 2,
    'both catalog and record-matched discovery must key by canonical FCT query identity');
  assert.match(source, /\[\.\.\.requested\]\.sort\(\)/);
  assert.match(source, /\[\.\.\.additional\]\.sort\(\)/);
  assert.match(source, /\[\.\.\.contextual\]\.sort\(\)/);
  assert.doesNotMatch(source, /ctx\.base,requested,additional,queryXml|ctx\.base,record,history\?\?"",requested,contextual,queryXml/);
  assert.match(source, /getOrLoadPolicyRegistry\("query",acceptedIdentity,"accepted-perspective-classes"/);
  assert.match(source, /Re-check approvals on every access/);
});

test('Tag Cloud executes under the active foreground owner, not a hard-coded Browse scope', () => {
  const cloud = read('src/canvas/left/personal-tag-cloud.tsx');
  const cards = read('src/canvas/left/personal-widget-cards.tsx');
  assert.match(cloud, /foregroundOwner: MaestroQueryScope/);
  assert.match(cloud, /scope=\{foregroundOwner\}/);
  assert.doesNotMatch(cloud, /PERSONAL_FACET_SCOPE|ribbon:"browse"/);
  assert.match(cards, /foregroundOwner=\{workspace\.foregroundOwner\}/);
});
