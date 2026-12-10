import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFctCountSparql } from '../src/lib/fct-count-sparql';
import type { FctQueryTree, FctQueryNode } from '../src/lib/fct-query';

const uri = (id: string, text: string): FctQueryNode => ({name:'value',id,attributes:{datatype:'uri'},text,children:[]});
const relation = (id: string, iri: string, children: FctQueryNode[] = []): FctQueryNode => ({name:'property',id,attributes:{iri},children});
const tree: FctQueryTree = {
  name:'query', attributes: {id:'a',addr:'@https://vec.demo.openlinksw.com/sparql',version:'0.8',ctr:'b4'},
  children:[
    {name:'class',id:'ac',attributes:{iri:'http://dbpedia.org/ontology/Band'},children:[]},
    relation('ae','http://dbpedia.org/ontology/genre',[uri('ag','http://dbpedia.org/resource/Dream_pop')]),
    relation('ai','http://dbpedia.org/ontology/hometown',[
      relation('ak','http://dbpedia.org/property/burglary',[
        {name:'axis',id:'an',attributes:{},children:[]}
      ]),
      relation('b0','http://dbpedia.org/property/aggravatedAssault'),
      relation('b3','http://dbpedia.org/property/populationTotal'),
      {name:'view',id:'a6',attributes:{type:'text',limit:'30',offset:'0'},children:[]}
    ]),
  ]
};
const projections = [
 {aggregate:'MIN' as const,expression:'?facetNumber' as const,alias:'min'},
 {aggregate:'MAX' as const,expression:'?facetNumber' as const,alias:'max'},
];

test('selected burglary domain uses bound ?ak directly, not a RHS-only OPTIONAL BIND',()=>{
 const query=buildFctCountSparql(tree,{predicate:'http://dbpedia.org/property/burglary',nodeId:'ak',projections});
 assert.ok(query);
 assert.match(query,/\?ai <http:\/\/dbpedia.org\/property\/burglary> \?ak \./);
 assert.match(query,/\(COUNT\(DISTINCT \?ai\) AS \?a_ct\)/);
 assert.match(query,/\(MIN\(\?facetNumber\) AS \?a_out_min\)/);
 assert.match(query,/\(MAX\(\?facetNumber\) AS \?a_out_max\)/);
 assert.match(query,/bif:isfinitenumeric\(\?ak\) = 1/);
 assert.match(query,/BIND \(IF\(bif:isfinitenumeric\(\?ak\) = 1, \?ak,/);
 assert.doesNotMatch(query,/bif:number\(/);
 assert.doesNotMatch(query,/OPTIONAL\s*\{\s*BIND\s*\(\?ak\s+AS\s+\?facetValue\)/);
 assert.doesNotMatch(query,/FILTER\s*\(isLiteral\(\?facetValue\)\)/);
});

test('other selected numeric nodes have independent direct candidates with original population intact',()=>{
 for (const [id,name] of [['b0','aggravatedAssault'],['b3','populationTotal']] as const) {
  const query=buildFctCountSparql(tree,{predicate:`http://dbpedia.org/property/${name}`,nodeId:id,projections});
  assert.ok(query);
  assert.match(query,new RegExp(`\\?ai <http://dbpedia.org/property/${name}> \\?${id} \\.`));
  assert.match(query,new RegExp(`isLiteral\\(\\?${id}\\)`));
  assert.doesNotMatch(query,new RegExp(`OPTIONAL \\{ BIND\\(\\?${id} AS \\?facetValue\\)`));
 }
});

test('the generic unselected domain retains an OPTIONAL predicate triple',()=>{
 const query=buildFctCountSparql(tree,{predicate:'urn:extraNumeric',projections});
 assert.ok(query);
 assert.match(query,/OPTIONAL \{ \?ai <urn:extraNumeric> \?facetValue \./);
});

test('a selected non-coercible numeric domain retains COUNT without filtering population',()=>{
 const q=buildFctCountSparql(tree,{predicate:'http://dbpedia.org/property/burglary',nodeId:'ak',projections:[
  {aggregate:'MIN',expression:'xsd:decimal(?facetValue)',alias:'min'},
  {aggregate:'MAX',expression:'xsd:decimal(?facetValue)',alias:'max'}
 ]});
 assert.ok(q);
 assert.match(q,/BIND \(\?ak AS \?facetValue\)/);
 assert.doesNotMatch(q,/OPTIONAL\s*\{\s*BIND\s*\(\?ak/);
});

// The actual count compiler and proxy share the canonical projection contract.
import { facetCountProjection } from '../src/lib/facet-count-projection';
test('compiled native and lexical numeric domains are admitted by the actual proxy validator',()=>{
 for(const [id,name] of [['ak','burglary'],['b0','aggravatedAssault'],['b3','populationTotal']] as const){
  const query=buildFctCountSparql(tree,{predicate:`http://dbpedia.org/property/${name}`,nodeId:id,projections});
  assert.ok(query);
  assert.deepEqual(facetCountProjection(query,true),{count:'a_ct',min:'a_out_min',max:'a_out_max'});
 }
});

test('verified complete native population compiles a single direct scalar aggregate',()=>{
 const q=buildFctCountSparql(tree,{predicate:'http://dbpedia.org/property/aggravatedAssault',nodeId:'b0',projections,nativeFiniteScope:true});
 assert.ok(q);
 assert.match(q,/COUNT\(DISTINCT \?ai\) AS \?a_ct/);
 assert.match(q,/MIN\(\?b0\) AS \?a_out_min/);
 assert.match(q,/MAX\(\?b0\) AS \?a_out_max/);
 assert.equal((q.match(/SELECT\b/g)??[]).length,1);
 assert.doesNotMatch(q,/bif:number\(|REGEX\(|\?facetNumber/);
 assert.deepEqual(facetCountProjection(q,true),{count:'a_ct',min:'a_out_min',max:'a_out_max'});
});
test('explicit native singleton uses direct numeric domain with independent population count',()=>{
 const singleton=structuredClone(tree);
 const hometown=singleton.children.find(n=>n.id==='ai')!;
 const numeric=hometown.children.find(n=>n.id==='ak')!;
 numeric.children.push({name:'value',id:'b5',attributes:{datatype:'http://www.w3.org/2001/XMLSchema#integer'},text:'83571',children:[]});
 const q=buildFctCountSparql(singleton,{predicate:'http://dbpedia.org/property/burglary',nodeId:'ak',projections});
 assert.ok(q);
 assert.match(q,/MIN\(\?ak\) AS \?a_out_min/);
 assert.match(q,/MAX\(\?ak\) AS \?a_out_max/);
 assert.match(q,/bif:isfinitenumeric\(\?ak\) = 1/);
 assert.doesNotMatch(q,/bif:number\(|\?facetNumber/);
 assert.deepEqual(facetCountProjection(q,true),{count:'a_ct',min:'a_out_min',max:'a_out_max'});
});

test('John/Idaho prototype preserves explicit native area and population-rank domains with axis metadata',()=>{
 const dbp='http://dbpedia.org/property/',dbo='http://dbpedia.org/ontology/',dbr='http://dbpedia.org/resource/';
 const value=(id:string,text:string,datatype:string):FctQueryNode=>({name:'value',id,text,attributes:{datatype},children:[]});
 const klass=(id:string,iri:string):FctQueryNode=>({name:'class',id,attributes:{iri},children:[]});
 const integer='http://www.w3.org/2001/XMLSchema#integer';
 const prototype:FctQueryTree={name:'query',attributes:{id:'a',ctr:'b8',version:'0.8',addr:'$ALL$@https://vec.demo.openlinksw.com/sparql',inference:'','same-as':''},children:[
  {name:'text',id:'d',attributes:{property:'http://www.w3.org/2000/01/rdf-schema#label'},text:'John',children:[]},
  klass('e',dbo+'Politician'),klass('f','http://schema.org/Person'),
  relation('l',dbo+'birthPlace',[
   relation('n',dbp+'governor',[klass('o',dbo+'Politician'),uri('p',dbr+'Brad_Little'),relation('a3',dbo+'party',[uri('a4',dbr+'Republican_Party_(United_States)')])]),uri('q',dbr+'Idaho'),
   relation('r',dbp+'areaTotalSqMi',[value('u','83571',integer),{name:'axis',id:'ae',attributes:{},children:[]}]),
   relation('s',dbp+'populationRank',[value('v','38',integer),{name:'axis',id:'ar',attributes:{},children:[]}]),
   relation('t',dbp+'timezone',[uri('w',dbr+'Pacific_Time_Zone'),relation('a5',dbp+'dstOffset',[value('a6','420.0','http://dbpedia.org/datatype/second')])]),
   {name:'view',id:'c',attributes:{type:'text',limit:'30',offset:'0'},children:[]}
  ])
 ]};
 for(const [nodeId,property] of [['r','areaTotalSqMi'],['s','populationRank']]){
  const q=buildFctCountSparql(prototype,{predicate:dbp+property,nodeId,projections});assert.ok(q);
  assert.match(q,/COUNT\(DISTINCT \?l\) AS \?a_ct/);
  assert.match(q,new RegExp(`MIN\\(\\?${nodeId}\\) AS \\?a_out_min`));
  assert.match(q,/83571/);assert.match(q,/Brad_Little/);assert.match(q,/420\.0/);
  assert.doesNotMatch(q,/bif:number\(|REGEX\(|\?facetNumber/);
  assert.deepEqual(facetCountProjection(q,true),{count:'a_ct',min:'a_out_min',max:'a_out_max'});
 }
});


test('count compiler expands class and property QNames from the FCT query namespace declarations',()=>{
 const qnameTree: FctQueryTree={
  name:'query',
  attributes:{id:'a',addr:'@https://vec.demo.openlinksw.com/sparql',version:'0.8',ctr:'b4','xmlns:bookmark':'http://www.w3.org/2002/01/bookmark#','xmlns:dcterms':'http://purl.org/dc/terms/'},
  children:[
   {name:'class',id:'ac',attributes:{iri:'bookmark:Bookmark'},children:[]},
   {name:'property',id:'ae',attributes:{iri:'dcterms:created'},children:[
    {name:'view',id:'a6',attributes:{type:'text',limit:'30',offset:'0'},children:[]}
   ]}
  ]
 };
 const query=buildFctCountSparql(qnameTree,undefined,undefined,undefined,'http://purl.org/dc/terms/created');
 assert.ok(query);
 assert.match(query,/<http:\/\/www\.w3\.org\/2002\/01\/bookmark#Bookmark>/);
 assert.match(query,/<http:\/\/purl\.org\/dc\/terms\/created>/);
 assert.doesNotMatch(query,/<bookmark:Bookmark>|<dcterms:created>/);
});
