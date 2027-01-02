import assert from "node:assert/strict";
import test from "node:test";
import {fctIri as iri, fctVariable as variable, fctIn as isIn, filter, values, serializeStandalonePatterns} from "../src/lib/fct-sparql-translator";

import {createSparqlBuilder} from "../src/lib/sparql-builder";

const a=iri("https://example.test/a"), b=iri("https://example.test/b");
const renderPattern=(pattern:Parameters<typeof serializeStandalonePatterns>[0][number])=>serializeStandalonePatterns([pattern]);

test("VALUES terms are space-separated and IN options are comma-separated",()=>{
 assert.equal(renderPattern(values(variable("p"),[a,b])),"VALUES ?p { <https://example.test/a> <https://example.test/b> }");
 assert.equal(renderPattern(filter(isIn(variable("p"),[a,b]))),"FILTER (?p IN (<https://example.test/a>, <https://example.test/b>))");
});
test("the shared builder serializes typed patterns with full IRIs",()=>{
 const query=createSparqlBuilder().buildQuery({kind:"ask",where:[values(variable("p"),[a]),filter(isIn(variable("p"),[a,b]))]});
 assert.match(query,/VALUES \?p \{ <https:\/\/example\.test\/a> \}/);
 assert.doesNotMatch(query,/ns1:/);
});
test("terms that could break out of their position are rejected",()=>{
 assert.throws(()=>iri("https://example.test/a> } INSERT {"));
 assert.throws(()=>variable("?x . ?y"));
});
