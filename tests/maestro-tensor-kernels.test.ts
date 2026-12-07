import test from 'node:test';
import assert from 'node:assert/strict';
import { kernels, type Metadata } from '../src/lib/tensor/kernels';
import { verifyVirtuosoEmbeddingTransport } from '../src/lib/tensor/virtuoso-embedding';
import { readSynsetPair, relationAgreement } from '../src/lib/predicate-synset';
const term=(v:string)=>({termType:'NamedNode',value:`urn:${v}`});
const lit=(v:number)=>({type:'literal' as const,value:String(v)});
const cases: [string,unknown,unknown,Metadata,number][]=[
 ['identity.rdfTerm',term('a'),term('a'),{},1],['ontological.zeroDistance',null,null,{},0],['lexical.exact','abc','ABC',{},0],
 ['numeric.absolute',2,5,{},3],['numeric.relative',-1,1,{},2],['numeric.log',10,100,{base:10},1],['numeric.squared',2,5,{},9],['numeric.ratio',2,4,{},.5],
 ['lexical.levenshtein','kitten','sitting',{},3],['lexical.damerauLevenshtein','CA','ABC',{},2],['lexical.hamming','😀b','😀c',{},1],['lexical.jaro','MARTHA','MARHTA',{},.9444444444444445],['lexical.jaroWinkler','MARTHA','MARHTA',{prefixScale:.1},.9611111111111111],
 ['vector.euclidean',[0,0],[3,4],{},5],['vector.manhattan',[0,0],[3,4],{},7],['vector.chebyshev',[0,0],[3,4],{},4],['vector.minkowski',[0,0],[3,4],{order:2},5],['vector.cosine',[1,0],[-1,0],{},-1],['vector.cosineDistance',[1,0],[-1,0],{},2],['vector.dot',[2,3],[4,5],{},23],
 ['set.jaccard',[term('a'),term('a'),term('b')],[term('b'),term('c')],{},1/3],['set.jaccardDistance',[],[],{},0],['set.dice',[term('a'),term('b')],[term('b'),term('c')],{},.5],['set.tversky',[term('a'),term('b')],[term('b'),term('c')],{alpha:1,beta:2},.25],['set.overlap',[term('a')],[term('a'),term('b')],{},1],['set.containment',[],[term('a')],{},1],
 ['temporal.interval','2026-01-01T00:00:00Z','2026-01-01T00:01:00Z',{},60],['temporal.directional','2026-01-01T00:01:00Z','2026-01-01T00:00:00Z',{beforeFactor:2,afterFactor:1},120],['spatial.haversine',[0,0],[0,90],{radius:1},Math.PI/2],['spatial.cartesian',[0,0],[3,4],{},5],
 ['normalization.identity',.7,null,{},.7],['normalization.linear',2,null,{scale:4},.5],['normalization.reciprocal',2,null,{scale:2},.5],['normalization.exponential',2,null,{scale:2},Math.exp(-1)],['normalization.gaussian',2,null,{scale:2},Math.exp(-1)],['normalization.exact',0,null,{},1],['normalization.threshold',2,null,{tolerance:2},1],['normalization.signedUnit',0,null,{},.5],['normalization.bounded',3,null,{lower:1,upper:5},.5],
 ['aggregation.weightedRadialRMS',[1,.2,.2],[1,1,1],{},1-Math.sqrt(1.28/3)],['aggregation.weightedArithmeticMean',[1,.2],[1,3],{},.4],['aggregation.minimum',[0,.2,1],[0,1,1],{},.2],['aggregation.weightedGeometricMean',[0,.25,1],[0,1,1],{},.5],['aggregation.weightedHarmonicMean',[1,.25],[1,3],{},4/13],['specification.exponential',.8,[{weight:1,semanticUnder:1,Us:.5,semanticOver:0,Es:0,cardinalityUnder:0,Uc:0,cardinalityOver:0,Ec:0}],{},.8*Math.exp(-.5)]
];
for(const [key,a,b,m,expected] of cases)test(`kernel ${key}`,()=>assert.ok(Math.abs(kernels[key](a,b,m)-expected)<1e-12));
test('every local kernel has an explicit test vector',()=>assert.deepEqual(Object.keys(kernels).sort(),cases.map(c=>c[0]).sort()));
test('invalid domains fail closed',()=>{assert.throws(()=>kernels['vector.cosine']([0,0],[1,0],{}),/Zero norm/);assert.throws(()=>kernels['lexical.hamming']('a','ab',{}));assert.throws(()=>kernels['aggregation.weightedRadialRMS']([1],[0],{}));assert.throws(()=>kernels['identity.rdfTerm']({termType:'BlankNode',value:'a'},{termType:'BlankNode',value:'a'},{}));assert.throws(()=>kernels['normalization.linear'](2,null,{scale:0}));});
test('pair scoring distinguishes zero, self and missing evidence',()=>{const c1={type:'uri' as const,value:'urn:a'};const counts={reference:lit(1),candidate:lit(1),common:lit(1),subjectsUnion:lit(1),agreeingSubjects:lit(1)};assert.equal(Number(readSynsetPair([{c1,...counts}],'urn:a','relation-agreement',15).similarity.value),relationAgreement({reference:1,candidate:1,common:1,subjectsUnion:1,agreeingSubjects:1}));assert.equal(readSynsetPair([{c1,...counts,common:lit(0),agreeingSubjects:lit(0)}],'urn:a','relation-agreement',15).similarity.value,'0');assert.equal(readSynsetPair([{c1,referenceDefinitions:lit(1),candidateDefinitions:lit(1),commonDefinitions:lit(0)}],'urn:a','rulealign',15).similarity.value,'0');assert.throws(()=>readSynsetPair([{c1,referenceDefinitions:lit(0),candidateDefinitions:lit(0),commonDefinitions:lit(0)}],'urn:a','rulealign',15),/Undefined/);assert.throws(()=>readSynsetPair([],'urn:a','rulealign',15),/Missing/);});
test('embedding adapter requires authorized model and verifies dimensions and revision',async()=>{const adapter=await verifyVirtuosoEmbeddingTransport({listAuthorizedModels:async()=>[{name:'model',revision:'rev',dimensions:2}],embedBatch:async texts=>texts.map(()=>[1,2])});assert.deepEqual(await adapter.embed(['a'],'model','rev'),[[1,2]]);await assert.rejects(adapter.embed(['a'],'model','other'),/Unverified/);await assert.rejects(verifyVirtuosoEmbeddingTransport({listAuthorizedModels:async()=>[{name:'m',revision:'r',dimensions:3}],embedBatch:async texts=>texts.map(()=>[1])}),/witness/);});
test('stdlib dot agrees with the former native ordered accumulation for real vectors',()=>{
 for(const [a,b] of [[[1e16,1,-1e16],[1,1,1]],[[0,-0,1e-14],[1,1,1]],[[1,.1,.3333333333333333],[.9999999999999999,.1,.7]]]){
  assert.equal(kernels['vector.dot'](a,b,{}),a.reduce((sum,x,i)=>sum+x*b[i],0));
 }
});

test('third-party lexical adapters preserve Unicode code point identity',()=>{assert.equal(kernels['lexical.levenshtein']('😀','😃',{}),1);assert.equal(kernels['lexical.hamming']('😀','😃',{}),1);});

test('specialist lexical metrics preserve unrestricted Damerau and Unicode',()=>{assert.equal(kernels['lexical.damerauLevenshtein']('CA','ABC',{}),2);assert.equal(kernels['lexical.damerauLevenshtein']('😀a','a😀',{}),1);assert.equal(kernels['lexical.jaro']('','',{}),1);assert.equal(kernels['lexical.jaro']('😀','😃',{}),0);assert.equal(kernels['lexical.jaroWinkler']('😀','😃',{prefixScale:.1}),0);});

test('harmonic mean handles zero, zero weights and subnormal closeness',()=>{const h=kernels['aggregation.weightedHarmonicMean'];assert.equal(h([0,1],[1,1],{}),0);assert.equal(h([0,1],[0,1],{}),1);assert.equal(h([1,1],[1,3],{}),1);assert.ok(h([Number.MIN_VALUE,1],[1,1],{})>0);assert.throws(()=>h([1],[0],{}));});
