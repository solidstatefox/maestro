import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildDerivedFunctionChain} from '../src/lib/derived-function-catalog';
import {compileFctDerivedColumnObservation,compileFctAnalysisObservations,compileFctXmlToSparql} from '../src/lib/fct-sparql-translator';
import {validateInlineFctExpression} from '../src/lib/fct-inline-expressions';
const addr='$ALL$@https://vec.demo.openlinksw.com/sparql';
const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="${addr}" ctr="bc" version="0.8"><property iri="http://dbpedia.org/ontology/hometown" rid="v" id="ai"><property iri="http://dbpedia.org/property/burglary" rid="x" id="ak"/><property iri="http://dbpedia.org/property/populationTotal" rid="a1" id="b3"/><property iri="urn:maestro:derived:b4" derive="function" pid="x" rid="a2" id="b4" expression="bif:power(CEIL(?ak), 2)"/><property iri="urn:maestro:derived:ba" derive="inline" pid="x" rid="a3" id="ba" expression="IF(?ak &lt; 500, &quot;Low&quot;, &quot;High&quot;)"/><view type="text" id="a6" limit="30" offset="0"/></property></query>`;
const page=[{type:'uri' as const,value:'http://dbpedia.org/resource/Idaho'}];
test('division promotes before literal and variable division; canonical dependencies retained',()=>{
 const expr=buildDerivedFunctionChain('ak',[{id:'a',functionId:'divide',parameter:'?b3'}]);
 assert.match(expr,/\* 1\.0e0\) \/ \?b3/);
 assert.deepEqual(validateInlineFctExpression(expr,new Set(['ak','b3'])),['ak','b3']);
 assert.match(buildDerivedFunctionChain('ak',[{id:'a',functionId:'divide',parameter:'2'}]),/\* 1\.0e0\) \/ 2/);
 assert.throws(()=>buildDerivedFunctionChain('ak',[{id:'a',functionId:'divide',parameter:'0'}]));
});
test('both derived modes compile against original FCT scope and explicit page, not a virtual RDF triple',()=>{
 for(const id of ['b4','ba']){
  const q=compileFctDerivedColumnObservation(xml,`urn:maestro:derived:${id}`,page,addr);
  assert.match(q,/VALUES\s+\?ai\s*\{/);
  assert.match(q,/http:\/\/dbpedia.org\/resource\/Idaho/);
  assert.match(q,new RegExp(`\\?${id} AS \\?obsValue`));
  assert.match(q,new RegExp(`BIND\\([\\s\\S]*?AS \\?${id}\\)`));
  assert.doesNotMatch(q,/<urn:maestro:derived:/);
 }
 assert.throws(()=>compileFctDerivedColumnObservation(xml,'urn:maestro:derived:b4',page,'$ALL$@https://example.org/sparql'),/address/);
});
test('preview projects both operands from one actual page-scoped observation query',()=>{
 const q=compileFctAnalysisObservations(xml,'ak',page,'(?ak * 1.0e0) / ?b3');
 assert.match(q,/\?ak AS \?previewOperand_ak/);
 assert.match(q,/\?b3 AS \?previewOperand_b3/);
 assert.match(q,/VALUES\s+\?ai/);
});
test('numeric diagnostic tabs and complete evidence are wired without a new browser request',()=>{
 const cards=readFileSync('src/canvas/left/personal-widget-cards.tsx','utf8');
 for(const label of ['Numeric XML','Numeric SPARQL','Datatype SPARQL'])assert.ok(cards.includes(label));
 const numeric=readFileSync('src/canvas/left/personal-numeric-facet.tsx','utf8');
 assert.match(numeric,/Response:\\n\$\{responseBody\}/);
 const facet=xml.replace('<view type="text" id="a6" limit="30" offset="0"/>','').replace('rid="x" id="ak"/>','rid="x" id="ak"><view type="list-count" id="a6" limit="30" offset="0"/></property>');
 const q=compileFctXmlToSparql(facet).datatypeEvidenceQuery;
 assert.ok(q);assert.match(q,/bif:isfinitenumeric\(\?ak\)/);assert.doesNotMatch(q,/LIMIT\s+30/);
});
