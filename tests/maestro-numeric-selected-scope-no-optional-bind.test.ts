import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFctCountSparql } from '../src/lib/fct-count-sparql';
import type { FctQueryTree } from '../src/lib/fct-query';

const tree: FctQueryTree = {
  name:'query', attributes:{id:'a',addr:'@https://vec.demo.openlinksw.com/sparql',version:'0.8',ctr:'b4'},
  children:[
    {name:'class',id:'ac',attributes:{iri:'http://dbpedia.org/ontology/Band'},children:[]},
    {name:'property',id:'ae',attributes:{iri:'http://dbpedia.org/ontology/genre'},children:[
      {name:'value',id:'ag',attributes:{datatype:'uri'},text:'http://dbpedia.org/resource/Dream_pop',children:[]}
    ]},
    {name:'property',id:'ai',attributes:{iri:'http://dbpedia.org/ontology/hometown'},children:[
      {name:'property',id:'ak',attributes:{iri:'http://dbpedia.org/property/burglary'},children:[
        {name:'axis',id:'an',attributes:{},children:[]}
      ]},
      {name:'property',id:'b0',attributes:{iri:'http://dbpedia.org/property/aggravatedAssault'},children:[]},
      {name:'property',id:'b3',attributes:{iri:'http://dbpedia.org/property/populationTotal'},children:[]},
      {name:'view',id:'a6',attributes:{type:'text',limit:'30',offset:'0'},children:[]}
    ]}
  ]
};

test('generic scalar count preserves the active FCT population and emits no provider-specific domain projection',()=>{
 const query=buildFctCountSparql(tree);
 assert.ok(query);
 assert.match(query,/COUNT\(DISTINCT \?a\) AS \?a_ct/);
 assert.match(query,/<http:\/\/dbpedia.org\/ontology\/Band>/);
 assert.match(query,/<http:\/\/dbpedia.org\/ontology\/genre>/);
 assert.match(query,/Dream_pop/);
 assert.doesNotMatch(query,/\b(?:MIN|MAX)\s*\(|facetNumber|facetLex|numericCoercion|dateFormat/);
});

test('generic count compiler has no caller-supplied predicate projection extension',()=>{
 const source = readFileSync('src/lib/fct-count-sparql.ts','utf8');
 assert.match(source,/export function buildFctCountSparql\(tree: FctQueryTree, kindDirection\?/);
 assert.doesNotMatch(source,/FacetCountExtension|numericDomain|temporalDomain|nativeFiniteScope/);
});
