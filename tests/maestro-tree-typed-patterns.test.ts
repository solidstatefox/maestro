import assert from "node:assert/strict";
import test from "node:test";
import {fctIri as iri, fctVariable as variable, fctIn as isIn, filter, values, serializeFctPatterns} from "../src/lib/fct-sparql-translator";

const a=iri("https://example.test/a"), b=iri("https://example.test/b");
const renderPattern=(pattern:Parameters<typeof serializeFctPatterns>[0][number])=>serializeFctPatterns([pattern]);

test("VALUES terms are space-separated and IN options are comma-separated",()=>{
 assert.equal(renderPattern(values(variable("p"),[a,b])),"VALUES ?p { <https://example.test/a> <https://example.test/b> }");
 assert.equal(renderPattern(filter(isIn(variable("p"),[a,b]))),"FILTER (?p IN (<https://example.test/a>, <https://example.test/b>))");
});
test("terms that could break out of their position are rejected",()=>{
 assert.throws(()=>iri("https://example.test/a> } INSERT {"));
 assert.throws(()=>variable("?x . ?y"));
});
