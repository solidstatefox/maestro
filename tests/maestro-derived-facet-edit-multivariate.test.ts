import {test} from "node:test";
import assert from "node:assert/strict";
import {buildDerivedFunctionChain} from "../src/lib/derived-function-catalog";
import {editInlineDerivedFacet} from "../src/lib/fct-derived-facets";
import {validateInlineFctExpression} from "../src/lib/fct-inline-expressions";
import type {FctQueryTree} from "../src/lib/fct-query";
const tree:FctQueryTree={name:"query",attributes:{id:"a",version:"0.8",ctr:"b0",addr:"$ALL$@https://example.org/sparql"},children:[
 {id:"ak",name:"property",attributes:{iri:"urn:population",rid:"x"},children:[]},
 {id:"al",name:"property",attributes:{iri:"urn:area",rid:"y"},children:[]},
 {id:"am",name:"property",attributes:{iri:"urn:maestro:derived:am",rid:"z",pid:"x",derive:"function",label:"Old",expression:"?ak",functionChain:"[]"},children:[{id:"an",name:"value",attributes:{datatype:"decimal"},text:"2",children:[]}]}
]};
test("structured math accepts a canonical second input, not arbitrary expression injection",()=>{
 const expr=buildDerivedFunctionChain("ak",[{id:"1",functionId:"divide",parameter:"?al"}]);
 assert.deepEqual(validateInlineFctExpression(expr,new Set(["ak","al"])),["ak","al"]);
 assert.throws(()=>buildDerivedFunctionChain("ak",[{id:"1",functionId:"divide",parameter:"?al) UNION {}"}]));
});
test("editing preserves node identity, children and original source, rejecting self references",()=>{
 const before=structuredClone(tree);const revised=editInlineDerivedFacet(tree,"am","Density","?ak / ?al","inline");
 assert.deepEqual(tree,before);
 assert.equal(revised.children[2].id,"am");
 assert.equal(revised.children[2].attributes.rid,"z");
 assert.equal(revised.children[2].attributes.pid,"x");
 assert.equal(revised.children[2].attributes.iri,"urn:maestro:derived:am");
 assert.deepEqual(revised.children[2].children,tree.children[2].children);
 assert.equal(revised.children[2].attributes.functionChain,undefined);
 assert.throws(()=>editInlineDerivedFacet(tree,"am","Bad","?am + 1","inline"),/unavailable/);
});

test("endpoint-catalog BIFs are accepted only when explicitly supplied to expression validation",()=>{
 const expression='bif:dict_contains_key(?ak, "population")';
 assert.deepEqual(validateInlineFctExpression(expression,new Set(["ak"]),new Set(["bif:dict_contains_key"])),["ak"]);
 assert.throws(()=>validateInlineFctExpression(expression,new Set(["ak"])),/Unsupported scalar function bif:dict_contains_key/);
});
