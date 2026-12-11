import test from "node:test";
import assert from "node:assert/strict";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";

const base = (sort: string) => `<?xml version="1.0"?>
<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" version="0.8">
  <property id="g" iri="https://schema.org/name" useAsLabel="true"/>
  <property id="i" iri="http://www.w3.org/2000/01/rdf-schema#label" useAsLabel="true"/>
  <view id="m" type="list" limit="30" offset="0" ${sort}/>
</query>`;

test("ROOT_LABEL compiles the selected root properties to the same c2 label used by Browse cards", () => {
  const compiled = compileFctXmlToSparql(base('sort-desc="ROOT_LABEL(?a, ?g, ?i)"'));
  assert.match(compiled.query, /COALESCE\\s*\\(\\s*STR\\(\\?g\\)\\s*,\\s*STR\\(\\?i\\)\\s*\\)\\s+AS\\s+\\?a_out_c2/);
  assert.match(compiled.query, /ORDER BY DESC\\s*\\(\\s*\\?a_out_c2\\s*\\)/);
});

test("IRI_RANK is a valid producer sort and supports both directions", () => {
  const descending = compileFctXmlToSparql(base('sort-desc="<LONG::IRI_RANK>(?a)"'));
  const ascending = compileFctXmlToSparql(base('sort-asc="<LONG::IRI_RANK>(?a)"'));
  assert.match(descending.query, /ORDER BY DESC\\s*\\(\\s*<LONG::IRI_RANK>\\s*\\(\\s*\\?a\\s*\\)\\s*\\)/);
  assert.match(ascending.query, /ORDER BY ASC\\s*\\(\\s*<LONG::IRI_RANK>\\s*\\(\\s*\\?a\\s*\\)\\s*\\)/);
});

test("ROOT_LABEL cannot reference non-root or unknown properties", () => {
  assert.throws(() => compileFctXmlToSparql(base('sort-desc="ROOT_LABEL(?a, ?missing)"')), /unknown FCT node ID|selected at the root breadcrumb/);
});
