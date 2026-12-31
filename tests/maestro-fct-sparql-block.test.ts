import {test} from "node:test";
import assert from "node:assert/strict";
import {validateDerivedSparqlBlock} from "../src/lib/fct-sparql-block";

test("SPARQL Block decodes nested numeric XML character references in FCT expressions",()=>{
  const result=validateDerivedSparqlBlock(
    'BIND(CONCAT(&#34;#&#34;, UCASE(STR(?mo))) AS ?output)',
    new Set(["mo"]),
  );
  assert.equal(result.block,'BIND(CONCAT("#", UCASE(STR(?mo))) AS ?output)');
  assert.equal(result.outputVariable,"output");
});

test("SPARQL Block accepts multi-stage suffixed hexadecimal channel bindings",()=>{
  const block=[
    'BIND(UCASE(STR(?mo)) AS ?hex_cf1)',
    'BIND(bif:aref(bif:sprintf_inverse(STR(SUBSTR(?hex_cf1, 1, 2)), "%x", 0), 0) AS ?red_cf1)',
    'BIND(IF(?red_cf1 > 0, "Red", "Other") AS ?output)',
  ].join(" ");
  const result=validateDerivedSparqlBlock(block,new Set(["mo"]));
  assert.match(result.block,/\?hex_cf1/);
  assert.match(result.block,/\?red_cf1/);
});

test("SPARQL Block accepts multi-column VALUES with string and numeric RDF terms",()=>{
  const block=[
    'VALUES (?digit_cf1 ?number_cf1) {',
    '  ("0" 0) ("1" 1) ("A" 10) ("F" 15)',
    '}',
    'FILTER(?digit_cf1 = ?inputDigit)',
    'BIND(?number_cf1 AS ?output)',
  ].join("\\n");
  const result=validateDerivedSparqlBlock(block,new Set(["inputDigit"]));
  assert.match(result.block,/VALUES \\(\\?digit_cf1 \\?number_cf1\\)/);
  assert.match(result.block,/\\("A" 10\\)/);
  assert.equal(result.outputVariable,"output");
});
