import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Parser} from 'n3';
import {TensorRegistry,MUI} from '../src/lib/tensor/registry';
import {validateTensorRegistryRdf} from '../src/lib/tensor/rdf-validation';
import type {SeedTerm,SeedTriple} from '../src/lib/seed-rdf-types';
const manifest=JSON.parse(readFileSync('graph/manifest.json','utf8')) as Record<string,string>;
function read(file:string):SeedTriple[]{const quads=new Parser({format:'Turtle'}).parse(readFileSync(file,'utf8'));const term=(t:typeof quads[number]['object']):SeedTerm=>{if(t.termType==='Literal')return {termType:'Literal',value:t.value,language:t.language,datatype:{value:t.datatype.value}};if(t.termType==='NamedNode'||t.termType==='BlankNode')return {termType:t.termType,value:t.termType==='BlankNode'?`${file}:${t.value}`:t.value};throw Error('Unexpected RDF term');};return quads.map(q=>({subject:term(q.subject as typeof q.object),predicate:term(q.predicate),object:term(q.object)}));}
const builtin=Object.entries(manifest).filter(([,v])=>v==='tensor').flatMap(([f])=>read('graph/'+f));
test('real seed catalog conforms to SHACL Core; local discovery and RDF-only extension',async()=>{await validateTensorRegistryRdf(builtin,[]);const r=new TensorRegistry(builtin);assert.equal(r.definitions.length,56);assert.equal(r.missing.length,4);assert.equal(r.definitions.filter(d=>r.isEligible(d)).length,45);assert.equal(await r.resolve(MUI+'LevenshteinDistance').compare('kitten','sitting'),3);assert.throws(()=>r.resolve(MUI+'SemanticTextDistance'),/unavailable/);const extension=read('graph/tensor/examples/enrollment-profile.ttl');await validateTensorRegistryRdf(builtin,extension);const e=new TensorRegistry(builtin,extension);assert.equal(e.definitions.length,58);
 const ex=e.get('urn:maestro:tensor:example:EnrollmentNormalization'),base=r.get(MUI+'LinearNormalization');
 console.log('ENROLLMENT CONTRACT',JSON.stringify({resolved:e.isResolved(ex),eligible:e.isEligible(ex),extension:{entryPoint:ex.entryPoint,implementationVersion:ex.implementationVersion,kind:ex.kind,backend:ex.backend,input:ex.input,output:ex.output,embedding:ex.embedding,embeddingVersion:ex.embeddingVersion,formula:ex.formula,latex:ex.latex,accepts:ex.accepts,parameters:ex.parameters},builtin:{entryPoint:base.entryPoint,implementationVersion:base.implementationVersion,kind:base.kind,backend:base.backend,input:base.input,output:base.output,embedding:base.embedding,embeddingVersion:base.embeddingVersion,formula:base.formula,latex:base.latex,accepts:base.accepts,parameters:base.parameters}}));
 assert.equal(e.normalize('urn:maestro:tensor:example:EnrollmentNormalization',10000,MUI+'TensorNonNegativeDistance'),.5);assert.throws(()=>new TensorRegistry(builtin,[builtin[0]]),/override/);});
test('registered Distance and Normalization functions expose LaTeX serializations for polymorphic composition',()=>{
 const r=new TensorRegistry(builtin);
 const composable=r.definitions.filter(d=>d.kind==='DistanceFunction'||d.kind==='NormalizationFunction');
 assert.ok(composable.length>0);
 assert.ok(composable.every(d=>Boolean(d.latex?.trim())),composable.filter(d=>!d.latex?.trim()).map(d=>d.iri).join(', '));
});
test('composite batch deduplicates text and reuses registered vector metric',async()=>{let requests=0;const r=new TensorRegistry(builtin,[],{embedding:{models:new Map([['m',{revision:'1',dimensions:2}]]),embed:async texts=>{requests++;assert.deepEqual(texts,['x','y']);return [[1,0],[0,1]];}}});assert.deepEqual(await r.resolve(MUI+'SemanticTextDistance').compareBatch([['x','y'],['x','x']],{model:'m',vectorMetric:MUI+'ManhattanDistance'}),[2,0]);assert.equal(requests,1);});

import {TensorCatalog} from '../src/lib/tensor/catalog';
import {LOCAL_KERNEL_ENTRY_POINTS} from '../src/lib/tensor/kernel-entry-points';
import {kernels} from '../src/lib/tensor/kernels';
test('metadata-only catalog and executable registry have identical trusted local capabilities',()=>{
  assert.deepEqual([...LOCAL_KERNEL_ENTRY_POINTS].sort(),Object.keys(kernels).sort());
  const catalog=new TensorCatalog(builtin), registry=new TensorRegistry(builtin);
  assert.deepEqual(catalog.definitions,registry.definitions);
  assert.deepEqual(catalog.definitions.map(d=>catalog.isEligible(d)),registry.definitions.map(d=>registry.isEligible(d)));
  assert.equal('resolve' in catalog,false);
});
