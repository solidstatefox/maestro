import test from "node:test";
import assert from "node:assert/strict";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";
import { normalizeCompiledFctBindings } from "../src/lib/fct-protocol-bindings";
import { buildFctCountSparql } from "../src/lib/fct-count-sparql";
import type { FctQueryTree } from "../src/lib/fct-query";

const BASE = 'http://openlinksw.com/services/facets/1.0';
const xml = (type: string, rootId: string, nodeId: string) =>
  `<query xmlns="${BASE}" id="${rootId}" addr="$ALL$@https://example.org/sparql">`+
  `<property iri="urn:governor" id="${nodeId}"><view type="${type}" limit="20" offset="0"/></property></query>`;

function checkBindingMap(compiled: ReturnType<typeof compileFctXmlToSparql>, key: string, external: string) {
  const alias = Object.entries(compiled.bindingAliases ?? {}).find(([, value]) => value === external)?.[0];
  assert.ok(alias, `missing protocol alias ${external}`);
  assert.notEqual(alias, key, 'compiler alias must not shadow the canonical RDF binding');
  const term = { type: 'uri', value: 'urn:unchanged' };
  const normalized = normalizeCompiledFctBindings({head:{vars:[alias!]},results:{bindings:[{[alias!]:term}]}},compiled.bindingAliases);
  assert.deepEqual(normalized.head?.vars,[external]);
  assert.deepEqual(normalized.results?.bindings,[{[external]:term}]);
}

test('node IDs n, p, o and c1 remain RDF bindings without shadowing FCT output columns', () => {
  for(const nodeId of ['n','p','o','c1']) for(const view of ['properties','properties-in','classes','list-count']) {
    const compiled=compileFctXmlToSparql(xml(view,'a',nodeId));
    assert.match(compiled.query,new RegExp(`\\?a <urn:governor> \\?${nodeId} \\.`));
    assert.doesNotMatch(compiled.query,/\(COUNT\([^\n]*\) AS \?n\)/);
    checkBindingMap(compiled, nodeId, view==='list-count'?'n':'c1');
    if(view==='list-count')assert.match(compiled.query,/COUNT\(\*\) AS \?a_ct/);
  }
});

test('root IDs that look like old protocol columns remain canonical', () => {
  for(const rootId of ['n','p','o','c1']) {
    const compiled=compileFctXmlToSparql(xml('list-count',rootId,'f'));
    assert.match(compiled.query,new RegExp(`\\?${rootId} <urn:governor> \\?f \\.`));
    assert.match(compiled.query,new RegExp(`COUNT\\(\\*\\) AS \\?${rootId}_ct`));
    checkBindingMap(compiled,rootId,'n');
  }
});

test('protocol normalization rejects two internal aliases mapping to one external column', () => {
  assert.throws(()=>normalizeCompiledFctBindings({head:{vars:['a_ct','a_out_ct']},results:{bindings:[]}},
    {a_ct:'n',a_out_ct:'n'}),/duplicate external/i);
  assert.throws(()=>normalizeCompiledFctBindings({head:{vars:['a_ct']},results:{bindings:[{a_ct:{type:'literal',value:'1'},n:{type:'literal',value:'2'}}]}},
    {a_ct:'n'}),/Duplicate external/i);
});

test('scalar numeric domain uses root-owned output aliases, not ?ct, ?min, or ?max',()=>{
 const tree: FctQueryTree = {name:'query',attributes:{id:'a',addr:'urn:g@https://example.org/sparql'},children:[
   {name:'class' as const,id:'n',attributes:{iri:'urn:Record'},children:[]},
   {name:'view' as const,id:'v',uiKey:'query-view',attributes:{type:'list'},children:[]},
 ]};
 const query=buildFctCountSparql(tree,{predicate:'urn:population',projections:[
   {aggregate:'MIN',expression:'xsd:decimal(?facetValue)',alias:'min'},
   {aggregate:'MAX',expression:'xsd:decimal(?facetValue)',alias:'max'}
 ]});
 assert.ok(query);
 assert.match(query,/COUNT\(DISTINCT \?a\) AS \?a_ct/);
 assert.match(query,/AS \?a_out_min/);
 assert.match(query,/AS \?a_out_max/);
 assert.doesNotMatch(query,/AS \?(?:ct|min|max)\b/);
});

test('synset scoring also restores private c1, including when the population root itself is c1',async()=>{
  const xml=`<query xmlns="${BASE}" id="c1" addr="$ALL$@https://example.org/sparql">`+
   `<class id="b" iri="urn:Record"/><property id="n" iri="urn:carrier">`+
   `<view type="properties-synset" algorithm="relation-agreement"/></property></query>`;
  const compiled=compileFctXmlToSparql(xml);
  assert.match(compiled.query,/\?c1 <urn:carrier> \?synObject/);
  assert.match(compiled.query,/\(\?synHead AS \?c1_out_c1\)/);
  assert.equal(compiled.bindingAliases?.c1_out_c1,'c1');
  const {executePredicateSynset}=await import('../src/lib/predicate-synset-execution');
  const lit=(n:number)=>({type:'literal',value:String(n)});
  const signal=new AbortController().signal;
  const rows=await executePredicateSynset(compiled,async q=>q===compiled.predicateSynset!.budgetQuery?
    {head:{vars:['candidates','pairs']},results:{bindings:[{candidates:lit(1),pairs:lit(3)}]}}:
    {head:{vars:['c1_out_c1','reference','candidate','common','subjectsUnion','agreeingSubjects']},results:{bindings:[{
      c1_out_c1:{type:'uri',value:'urn:match'},reference:lit(3),candidate:lit(3),common:lit(3),subjectsUnion:lit(3),agreeingSubjects:lit(3),
    }]}}
  ,signal);
  assert.equal(rows[0].c1.value,'urn:match');
});
