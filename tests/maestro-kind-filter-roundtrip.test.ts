import test from 'node:test';
import assert from 'node:assert/strict';
import { hydrateMaestroKinds, clearMaestroKinds, maestroKindFilter } from '../src/lib/maestro-kinds';
import { serializeFctQuery } from '../src/lib/fct-query-serialize';
import { compileFctXmlToSparql } from '../src/lib/fct-sparql-translator';
import { setQueryViewAttributes } from '../src/lib/fct-query-derived';
import type { FctQueryTree } from '../src/lib/fct-query';

test('actual FCT XML round-trip keeps the entire escaped predicate and its cache identity',()=>{
  try {
    hydrateMaestroKinds([{id:'web-url',pattern:'^https?://(?:a&b|c"d|<e>|[?]value|\\.test)'}]);
    const filter=maestroKindFilter('web-url');
    const tree:FctQueryTree={name:'query',attributes:{id:'a',addr:'http://dbpedia.org/resource/Daniel_Day-Lewis@https://linkeddata.uriburner.com/sparql'},children:[{
      id:'b',name:'view',attributes:{type:'properties',limit:'400',offset:'0',kind:'web-url',kindFilter:filter,'kindFilter-property':filter,'kindFilter-role':'isIRI(?value)'},children:[]
    }]};
    const clone=setQueryViewAttributes(tree,{'kindFilter-property':null,'kindFilter-role':null});
    assert.ok(tree.children[0].attributes['kindFilter-role']);
    const xml=serializeFctQuery(clone);
    assert.match(xml,/kindFilter="/);
    assert.match(xml,/&amp;/);assert.match(xml,/&quot;/);assert.match(xml,/&lt;/);
    assert.doesNotMatch(xml,/kindFilter-(property|role)/);
    const first=compileFctXmlToSparql(xml).query;
    assert.match(first,/REGEX\(STR\(\?a_facet_object\)/);
    assert.ok(first.includes('[?]value'),'reserved variable-like characters inside regex remain literal');
    clearMaestroKinds();
    assert.equal(compileFctXmlToSparql(xml).query,first);
    hydrateMaestroKinds([{id:'web-url',pattern:'^https://'}]);
    const changed=serializeFctQuery(setQueryViewAttributes(clone,{kindFilter:maestroKindFilter('web-url')}));
    assert.notEqual(changed,xml);
    assert.notEqual(compileFctXmlToSparql(changed).query,first);
    assert.equal(compileFctXmlToSparql(xml).query,first);
    assert.throws(()=>compileFctXmlToSparql(serializeFctQuery(setQueryViewAttributes(clone,{kindFilter:null}))),/requires kindFilter/);
  } finally {clearMaestroKinds();}
});


test('legacy <view sort> is rejected by both serialization and SPARQL compilation',()=>{
  const addr='http://dbpedia.org/resource/Daniel_Day-Lewis@https://linkeddata.uriburner.com/sparql';
  const tree:FctQueryTree={name:'query',attributes:{id:'a',addr},children:[
    {id:'b',name:'view',attributes:{type:'list',sort:'count'},children:[]}
  ]};
  assert.throws(()=>serializeFctQuery(tree),/<view sort> is not supported/);
  const xml=`<query id="a" addr="${addr}"><view id="b" type="list" sort="count"/></query>`;
  assert.throws(()=>compileFctXmlToSparql(xml),/<view sort> is not supported/);
});

test('Kind attributes are limited to Properties and Properties-in views',()=>{
  const addr='http://dbpedia.org/resource/Daniel_Day-Lewis@https://linkeddata.uriburner.com/sparql';
  const values:Record<string,string>={
    kind:'web-url',kindFilter:'isIRI(?value)','kind-property':'web-url',
    'kindFilter-property':'isIRI(?value)','kind-role':'web-url','kindFilter-role':'isIRI(?value)'
  };
  for(const [name,value] of Object.entries(values)){
    const tree:FctQueryTree={name:'query',attributes:{id:'a',addr},children:[
      {id:'b',name:'view',attributes:{type:'list',[name]:value},children:[]}
    ]};
    assert.throws(()=>serializeFctQuery(tree),/Kind attributes are supported only on Properties and Properties-in views/);
  }
  const xml=`<query id="a" addr="${addr}"><view id="b" type="list" kindFilter-property="isIRI(?value)"/></query>`;
  assert.throws(()=>compileFctXmlToSparql(xml),/Kind attributes are supported only on Properties and Properties-in views/);
  const allowed:FctQueryTree={name:'query',attributes:{id:'a',addr},children:[
    {id:'b',name:'view',attributes:{type:'properties-in',kind:'web-url',kindFilter:'isIRI(?value)'},children:[]}
  ]};
  assert.doesNotThrow(()=>serializeFctQuery(allowed));
});
