import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ensureFctQueryIds, isValidFctNodeId, nextFctQueryId, nextLetterLeadingFctCounter, pureLetterRange, allocateLetterLeadingFctId, fctNodeCounterEncoding, parseFctNodeCounter, VERSION_0_8 } from '../src/lib/fct-node-identity.ts';

const query = (ctr, children = [], root = 'a', version) => ({
  name: 'query',
  attributes: { id: root, ctr: String(ctr), ...(version ? {version} : {}) },
  children,
});

test('base36 node IDs are filtered by their most significant digit, not by remainder', () => {
  for (const [n, expected] of [
    [10, 10], [35, 35], [36, 360], [45, 360], [46, 360],
    [359, 360], [360, 360], [395, 395], [1295, 1295],
    [1296, 12960], [1297, 12960], [12959, 12960], [12960, 12960],
    [46655, 46655], [46656, 466560],
  ]) {
    assert.equal(nextLetterLeadingFctCounter(n), expected, `${n.toString(36)} must skip to ${expected.toString(36)}`);
    assert.match(expected.toString(36), /^[a-z]/);
  }
  for (const id of ['a', 'z', 'a0', 'az', 'zz', 'a00', 'zzz', 'abc']) assert.ok(isValidFctNodeId(id), id);
  for (const id of ['0', '9', '10', '1a', '9z', '100', '3z', '1zz', '', 'A', 'query-view']) assert.equal(isValidFctNodeId(id), false, id);
});

test('query allocator jumps invalid-leading blocks and remains monotonic', () => {
  for (const [start, expectedId, expectedCounter] of [
    [10, 'b', 'c'], [35, 'z', 'a0'], [36, 'a0', 'a1'],
    [359, 'a0', 'a1'], [1295, 'zz', 'a00'], [1296, 'a00', 'a01'],
  ]) {
    // root a is reserved, so ctr=10 allocates b.
    const next = nextFctQueryId(query(start));
    assert.deepEqual(next, { id: expectedId, ctr: expectedCounter });
  }
});

test('legacy numeric-leading XML IDs are replaced without changing valid alphabetic IDs', () => {
  const fixed = ensureFctQueryIds(query(35, [
    { id: '10', name: 'property', attributes: { iri: 'urn:one' }, children: [] },
    { id: 'z', name: 'property', attributes: { iri: 'urn:two' }, children: [] },
    { id: '1a', name: 'view', attributes: { type: 'list' }, children: [] },
  ]));
  const ids = [fixed.attributes.id, ...fixed.children.map(n => n.id)];
  assert.equal(ids[0], 'a');
  assert.equal(ids[2], 'z');
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(isValidFctNodeId), ids.join(','));
  assert.deepEqual([fixed.children[0].uiKey, fixed.children[2].uiKey], ['10', '1a']);
  assert.ok(parseInt(fixed.attributes.ctr, 36) > 360);
  assert.deepEqual(ensureFctQueryIds(fixed), fixed);
});


test('base36 ctr always advances beyond the highest allocated ID and skips numeric-leading blocks', () => {
  const normalized = ensureFctQueryIds(query(10, [
    {id:'z',name:'property',attributes:{iri:'urn:z'},children:[]},
    {id:'a0',name:'view',attributes:{type:'list'},children:[]},
  ]));
  assert.equal(normalized.attributes.ctr, 'a1');
  assert.deepEqual(nextFctQueryId(normalized), {id:'a1',ctr:'a2'});
  assert.equal(ensureFctQueryIds(normalized).attributes.ctr, 'a1');
  for (const ctr of [35,36,359,1295,1296,12959,46655,46656]) {
    const advanced = nextFctQueryId(query(ctr));
    assert.ok(isValidFctNodeId(advanced.id), advanced.id);
    assert.equal(parseInt(advanced.ctr, 36), nextLetterLeadingFctCounter(parseInt(advanced.id,36)+1));
  }
});

test('pure-letter union selector jumps numerical blocks without skipping valid identifiers',()=>{
 let expected=10;for(let n=10;n<200000;n++){while(expected<n||!(/^[a-z]+$/.test(expected.toString(36))))expected++;assert.equal(pureLetterRange(n),expected);}
 for(const [start,id,counter] of [['z','z','aa'],['az','az','ba'],['zz','zz','aaa']])assert.deepEqual(allocateLetterLeadingFctId(start,'base36',new Set(),pureLetterRange),{id,counter});
});

test('version 0.8 decodes base36 ctr and missing/unknown version defaults to decimal', () => {
  const legacy = query('361', [{id:'z',name:'property',attributes:{iri:'urn:z'},children:[]},{id:'a0',name:'view',attributes:{type:'list'},children:[]}]);
  const base36 = query('a1', legacy.children, 'a', VERSION_0_8);
  assert.deepEqual(ensureFctQueryIds(legacy), ensureFctQueryIds(base36));
  assert.equal(nextFctQueryId(legacy).id, 'a1');
  assert.equal(nextFctQueryId(base36).id, 'a1');
  assert.equal(nextFctQueryId(legacy).ctr, 'a2');
  assert.equal(ensureFctQueryIds(query('360')).attributes.ctr, 'a0');
  assert.equal(ensureFctQueryIds(query('a0', [], 'a', VERSION_0_8)).attributes.ctr, 'a0');
});

test('explicit version controls otherwise ambiguous digits; normalized documents use one namespace and version 0.8', () => {
  assert.equal(fctNodeCounterEncoding(undefined), 'decimal');
  assert.equal(fctNodeCounterEncoding('0.7'), 'decimal');
  assert.equal(fctNodeCounterEncoding('1.0'), 'decimal');
  assert.equal(fctNodeCounterEncoding(VERSION_0_8), 'base36');
  assert.equal(parseFctNodeCounter('10'), 10);
  assert.equal(parseFctNodeCounter('10', VERSION_0_8), 360);
  const legacy = ensureFctQueryIds(query('10'));
  const versioned = ensureFctQueryIds(query('10', [], 'a', VERSION_0_8));
  assert.equal(legacy.attributes.ctr, 'b');
  assert.equal(versioned.attributes.ctr, 'a0');
  assert.equal(legacy.attributes.version, VERSION_0_8);
  assert.equal(versioned.attributes.version, VERSION_0_8);
  assert.equal(ensureFctQueryIds(query('10', [], 'a', '999')).attributes.ctr, 'b');
  assert.deepEqual(ensureFctQueryIds(legacy), legacy);
  assert.deepEqual(ensureFctQueryIds(versioned), versioned);
});
