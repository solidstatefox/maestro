import test from 'node:test';import assert from 'node:assert/strict';
import {facetResult,compareFacetRuns} from '../tools/facet-benchmark-results.mjs';
const body=(rows)=>JSON.stringify({head:{vars:['c1','n','sampleVal']},results:{bindings:rows}});
const row=(uri,n,sample='a')=>({c1:{type:'uri',value:uri},n:{type:'literal',value:n},sampleVal:{type:'literal',value:sample}});
const parse=(rows,headers={},status=200)=>facetResult(status,new Headers(headers),body(rows));
test('aggregate comparisons ignore SAMPLE and ordering but preserve exact large integer counts',()=>{
 const a=parse([row('urn:a','9007199254740993'),row('urn:b','2')]);const b=parse([row('urn:b','+02','different'),row('urn:a','9007199254740993')]);assert.deepEqual(a.keys,b.keys);
 assert.notDeepEqual(a.keys,parse([row('urn:a','9007199254740992'),row('urn:b','2')]).keys);
});
test('incomplete, malformed and duplicate evidence fails closed',()=>{
 for(const headers of [{'x-sql-state':'S1TAT'},{'x-sparql-anytime':'1'},{'x-maestro-incomplete':'true'},{'x-sql-message':'timeout'}])assert.equal(parse([],headers).complete,false);
 assert.equal(parse([],{},206).complete,false);assert.equal(parse([row('urn:a','1'),row('urn:a','1')]).complete,false);assert.equal(parse([row('urn:a','1.5')]).complete,false);assert.equal(facetResult(200,new Headers(),'bad').complete,false);
});
test('only equivalent complete runs yield medians',()=>{
 const results=['original','optimized','populationFirst'].map((variant,i)=>({...parse([row('urn:a','1')]),variant,elapsed:i+1}));assert.deepEqual(compareFacetRuns(results),{equivalent:true,medianMs:{original:1,optimized:2,populationFirst:3}});assert.equal(compareFacetRuns([...results,{...results[0],complete:false}]).medianMs,null);assert.equal(compareFacetRuns([...results,{...results[0],keys:[]}]).equivalent,false);
});
