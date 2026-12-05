import {test} from "node:test";
import assert from "node:assert/strict";
import {DERIVED_FUNCTION_CATALOG,DERIVED_FUNCTION_GROUPS,buildDerivedFunctionChain,buildRadixConversion,RADIX_CONVERSIONS} from "../src/lib/derived-function-catalog";
import {validateInlineFctExpression} from "../src/lib/fct-inline-expressions";
import {derivedSampleExpressionQuery,derivedPipelineInputExpression} from "../src/lib/derived-function-preview";
import {compileFctAnalysisObservations} from "../src/lib/fct-sparql-translator";
import type {FctQueryTree} from "../src/lib/fct-query";
import {spawnInlineDerivedFacet} from "../src/lib/fct-derived-facets";
const chain=(ids:string[])=>buildDerivedFunctionChain("ak",ids.map((functionId,n)=>({id:String(n),functionId,parameter:"2"})));
test("complete grouped graph-compatible scalar catalogue has unique stable IDs",()=>{
  assert.ok(DERIVED_FUNCTION_CATALOG.length>=30);
  assert.equal(new Set(DERIVED_FUNCTION_CATALOG.map(item=>item.id)).size,DERIVED_FUNCTION_CATALOG.length);
  assert.ok(DERIVED_FUNCTION_GROUPS.every(g=>DERIVED_FUNCTION_CATALOG.some(f=>f.group===g)));
  for(const fn of DERIVED_FUNCTION_CATALOG){
    const expression=buildDerivedFunctionChain("ak",[{id:"step",functionId:fn.id,parameter:fn.parameter?.defaultValue??""}]);
    assert.deepEqual(validateInlineFctExpression(expression,new Set(["ak"])),["ak"],fn.id);
  }
});
test("every supported radix conversion passes the preview expression validator",()=>{
  for(const [source,targets] of Object.entries(RADIX_CONVERSIONS)){
    for(const target of targets){
      const expression=buildRadixConversion("?ak",source as keyof typeof RADIX_CONVERSIONS,target);
      assert.deepEqual(validateInlineFctExpression(expression,new Set(["ak"])),["ak"],`${source} to ${target}`);
    }
  }
});
test("preview input is the evaluated output of all preceding pipeline passes",()=>{
  const build=(pass:string,input:string)=>pass==="functions"?`ABS((${input}))`:pass==="strings"?`LCASE(STR(${input}))`:`STR(${input})`;
  const pipeline=["functions","strings","expression"];
  assert.equal(derivedPipelineInputExpression("ak",pipeline,"functions",build),"?ak");
  assert.equal(derivedPipelineInputExpression("ak",pipeline,"strings",build),"ABS((?ak))");
  assert.equal(derivedPipelineInputExpression("ak",pipeline,"expression",build),'LCASE(STR(ABS((?ak))))');
  assert.equal(derivedPipelineInputExpression("ak",pipeline,null,build),'LCASE(STR(ABS((?ak))))');
});

test("Add wraps previous output, supports deep f(g(a(b(x))) composition",()=>{
  assert.equal(chain(["sqrt","sin","abs","floor"]),"FLOOR((ABS((bif:sin((bif:sqrt((?ak))))))))");
});
test("integer division promotes the numerator to fractional arithmetic",()=>{
  const expression=buildDerivedFunctionChain("ak",[{id:"divide",functionId:"divide",parameter:"2"}]);
  assert.equal(expression,"(((?ak) * 1.0e0) / 2)");
  assert.match(expression,/1\.0e0/);
  assert.deepEqual(validateInlineFctExpression(expression,new Set(["ak"])),["ak"]);
});
test("parameters reject injections and numeric unsafe values",()=>{
  assert.throws(()=>buildDerivedFunctionChain("ak",[{id:"1",functionId:"add",parameter:"0); DROP GRAPH ?g"}]),/finite numeric/);
  assert.throws(()=>buildDerivedFunctionChain("ak",[{id:"1",functionId:"divide",parameter:"0"}]),/zero/);
  assert.throws(()=>buildDerivedFunctionChain("ak",[{id:"1",functionId:"nth-root",parameter:"0.5"}]),/integer/);
});
test("sample uses actual current Results page through authoritative observation compiler",()=>{
  const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" addr="$ALL$@https://vec.demo.openlinksw.com/sparql" id="a" ctr="b4" version="0.8">
    <class iri="http://dbpedia.org/ontology/Band" id="ac"/>
    <property iri="http://dbpedia.org/ontology/hometown" id="ai" rid="v">
      <value datatype="uri" id="al">http://dbpedia.org/resource/Detroit</value>
      <property iri="http://dbpedia.org/property/burglary" id="ak" rid="x">
        <value datatype="http://www.w3.org/2001/XMLSchema#double" id="am">1027.0999999999999091</value>
      </property>
      <view type="text" id="a6" limit="30" offset="0"/>
    </property>
  </query>`;
  const query=compileFctAnalysisObservations(xml,"ak",[{type:"uri",value:"http://dbpedia.org/resource/Detroit"}]);
  assert.match(query,/VALUES \?ai \{ <http:\/\/dbpedia.org\/resource\/Detroit> \}/);
  assert.match(query,/\?ak AS \?obsValue/);
  assert.match(query,/1027\.0999999999999091/);
});
test("preview uses actual typed RDF values with exact SPARQL term and cannot inject",()=>{
  const query=derivedSampleExpressionQuery("ak",chain(["square"]),{type:"literal",value:"1027.0999999999999091",datatype:"http://www.w3.org/2001/XMLSchema#double"});
  assert.match(query,/VALUES \?ak \{ "1027.0999999999999091"\^\^<http:\/\/www.w3.org\/2001\/XMLSchema#double> \}/);
  assert.match(query,/AS \?previewOutput/);
  assert.throws(()=>derivedSampleExpressionQuery("ak","?ak + ?evil",{type:"literal",value:"1"}),/unavailable/);
});

test("function mode creates an independent sibling, preserving original source and chain metadata",()=>{
  const tree:FctQueryTree={name:"query",attributes:{id:"a",ctr:"b5",version:"0.8",addr:"$ALL$@https://vec.demo.openlinksw.com/sparql"},children:[
    {id:"ak",name:"property",attributes:{iri:"http://dbpedia.org/property/burglary",rid:"x"},children:[]},
    {id:"a6",name:"view",attributes:{type:"list",limit:"20"},children:[]},
  ]};
  const expression=buildDerivedFunctionChain("ak",[{id:"1",functionId:"sqrt",parameter:""}]);
  const saved=spawnInlineDerivedFacet(tree,"ak","Burglary root",expression,"function",'[{'+'"functionId":"sqrt","parameter":""'+'}]');
  assert.deepEqual(saved.children[0],tree.children[0],"Source retains its exact binding and constraints");
  assert.equal(saved.children.length,3);
  const derived=saved.children.find(item=>item.attributes.derive==="function");
  assert.ok(derived);
  assert.equal(derived?.attributes.pid,"x");
  assert.match(derived?.attributes.functionChain??"",/sqrt/);
  assert.equal(derived?.attributes.expression,expression);
});
