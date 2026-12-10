import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGraphComparisonQuery,compareGraphBatch} from '../src/lib/tensor/remote-graph';
const addr='urn:graph@https://example.test/sparql';
const metadata={predicate:'urn:p',maxDepth:2,upWeight:1,downWeight:0.5};
const pair=['urn:a','urn:b'] as const;
const term=(value:number)=>({type:'literal',value:String(value)});
test('graph comparisons scope and reject injected IRI',()=>{
 assert.match(buildGraphComparisonQuery('graph.equivalence',addr,[pair],metadata),/FROM <urn:graph>/);
 assert.doesNotMatch(buildGraphComparisonQuery('graph.equivalence','$ALL$@https://example.test/sparql',[pair],metadata),/FROM/);
 assert.throws(()=>buildGraphComparisonQuery('graph.shortestPath',addr,[['urn:a> }','urn:b']],metadata));
 assert.match(buildGraphComparisonQuery('graph.shortestPath',addr,[pair],metadata),/t_shortest_only/);
});
test('ordered pairs deduplicate and Jaccard uses complete union',async()=>{
 let reads=0;
 const scores=await compareGraphBatch('graph.sharedClass',addr,[pair,pair],metadata,async()=>{reads++;return [{i:term(0),total:term(4),common:term(1)}]});
 assert.deepEqual(scores,[0.25,0.25]);assert.equal(reads,1);
});
test('missing, duplicate or inconsistent evidence fails closed',async()=>{
 await assert.rejects(compareGraphBatch('graph.shortestPath',addr,[pair],metadata,async()=>[]),/No complete/);
 await assert.rejects(compareGraphBatch('graph.sharedClass',addr,[pair],metadata,async()=>[{i:term(0),total:term(0),common:term(0)}]),/Undefined/);
 await assert.rejects(compareGraphBatch('graph.equivalence',addr,[pair],metadata,async()=>[{i:term(0),score:term(1)},{i:term(0),score:term(1)}]),/Duplicate/);
});
