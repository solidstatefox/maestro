import assert from "node:assert/strict";
import test from "node:test";
import {buildSkosHierarchy,rollupSkosNumericValues,validateSkosAggregateExpression} from "../src/lib/skos-tree";

const S="http://www.w3.org/2004/02/skos/core#";
const R="http://www.w3.org/2000/01/rdf-schema#";
const iri=(n:string)=>`https://example.test/${n}`;

test("SKOS roots honor scheme top concepts and broader/narrower inverse forms",()=>{
 const hierarchy=buildSkosHierarchy([
  {subject:iri("scheme"),predicate:S+"hasTopConcept",object:iri("root")},
  {subject:iri("scheme"),predicate:R+"label",object:"Scheme",label:"Scheme"},
  {subject:iri("a"),predicate:S+"broader",object:iri("root")},
  {subject:iri("root"),predicate:S+"narrower",object:iri("b")},
  {subject:iri("a"),predicate:S+"inScheme",object:iri("scheme")},
  {subject:iri("a"),predicate:R+"label",object:"Alice",label:"Alice"},
  {subject:iri("a"),predicate:S+"prefLabel",object:"Alice Preferred",label:"Alice Preferred"},
 ]);
 assert.deepEqual(hierarchy.roots,[iri("root")]);
 assert.deepEqual(hierarchy.children.get(iri("root")),[iri("a"),iri("b")]);
 assert.equal(hierarchy.concepts.get(iri("a"))?.label,"Alice Preferred");
 assert.deepEqual(hierarchy.concepts.get(iri("a"))?.schemes,[iri("scheme")]);
 assert.equal(hierarchy.schemeLabels.get(iri("scheme")),"Scheme");
 assert.equal(hierarchy.concepts.has(iri("scheme")),false);
});

test("transitive-only hierarchy edges are retained and cycles are bounded",()=>{
 const hierarchy=buildSkosHierarchy([
  {subject:iri("leaf"),predicate:S+"broaderTransitive",object:iri("root")},
  {subject:iri("root"),predicate:S+"narrower",object:iri("middle")},
  {subject:iri("middle"),predicate:S+"narrower",object:iri("root")},
 ]);
 assert.ok(hierarchy.children.get(iri("root"))?.includes(iri("leaf")));
 assert.ok(hierarchy.cycleEdges.length>0);
});

test("numeric rollups preserve own values and deduplicate a shared descendant",()=>{
 const hierarchy=buildSkosHierarchy([
  {subject:iri("a"),predicate:S+"narrower",object:iri("shared")},
  {subject:iri("b"),predicate:S+"narrower",object:iri("shared")},
  {subject:iri("shared"),predicate:S+"narrower",object:iri("leaf")},
 ]);
 const own=new Map<string,Map<string,{sampleId:string;value:number}[]>>([
  [iri("a"),new Map([["population",[{sampleId:"a",value:10}]]])],
  [iri("b"),new Map([["population",[{sampleId:"b",value:20}]]])],
  [iri("shared"),new Map([["population",[{sampleId:"shared",value:5}]]])],
  [iri("leaf"),new Map([["population",[{sampleId:"leaf",value:2}]]])],
 ]);
 const rolled=rollupSkosNumericValues(hierarchy,own);
 assert.equal(rolled.get(iri("a"))?.get("population")?.sum,17);
 assert.equal(rolled.get(iri("b"))?.get("population")?.sum,27);
 assert.equal(rolled.get(iri("shared"))?.get("population")?.sum,7);
 assert.equal(rolled.get(iri("a"))?.get("population")?.count,3);
});

test("custom aggregate cards accept bounded aggregate expressions only",()=>{
 assert.equal(validateSkosAggregateExpression("COUNT(DISTINCT ?resource)"),"COUNT(DISTINCT ?resource)");
 assert.equal(validateSkosAggregateExpression("AVG(?population) / 1000"),"AVG(?population) / 1000");
 assert.equal(validateSkosAggregateExpression('GROUP_CONCAT(?label; SEPARATOR=\",\")'),'GROUP_CONCAT(?label; SEPARATOR=\",\")');
 assert.throws(()=>validateSkosAggregateExpression("COUNT(*) } UNION { ?s ?p ?o"),/aggregate expression/);
 assert.throws(()=>validateSkosAggregateExpression("SELECT * WHERE {?s ?p ?o}"),/aggregate expression/);
});
