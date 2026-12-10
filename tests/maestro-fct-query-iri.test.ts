import test from "node:test";
import assert from "node:assert/strict";
import { createFctQueryIriApi } from "../src/lib/fct-query-iri";
import { createFctIriContext } from "../src/lib/fct-iri";
import { fctQueryTreeApi, type FctQueryNode, type FctQueryTree } from "../src/lib/fct-query";
import { parseFctAuthoringTree } from "../src/lib/fct-query-clone";

const node = (id: string, name: string, attributes: Record<string, string> = {}, children: FctQueryNode[] = []): FctQueryNode =>
  ({ id, name, attributes, children });

function fixture(): FctQueryTree {
  return {
    name: "query",
    attributes: { xmlns: "http://openlinksw.com/services/facets/1.0", "xmlns:ex": "https://example.test/root#" },
    children: [
      node("rootMetric", "metric", { iri: "ex:Distance" }),
      node("nested", "axis", { "xmlns:ex": "https://example.test/nested#" }, [
        node("nestedMetric", "metric", { iri: "ex:Distance" }),
        node("deeper", "axis", { "xmlns:ex": "https://example.test/deeper#" }, [
          node("deepMetric", "metric", { iri: "ex:Distance" }),
        ]),
      ]),
      node("sibling", "axis", {}, [node("siblingMetric", "metric", { iri: "ex:Distance" })]),
    ],
  };
}

test("FCT IRI expansion inherits root and ancestor namespace declarations and honors shadowing", () => {
  const api = createFctQueryIriApi(fixture());
  assert.equal(api.expand("ex:Distance", "rootMetric"), "https://example.test/root#Distance");
  assert.equal(api.expand("ex:Distance", "nestedMetric"), "https://example.test/nested#Distance");
  assert.equal(api.expand("ex:Distance", "deepMetric"), "https://example.test/deeper#Distance");
  assert.equal(api.expand("ex:Distance", "siblingMetric"), "https://example.test/root#Distance");
});

test("FCT IRI equality compares expanded identifiers in each node's own namespace scope", () => {
  const api = createFctQueryIriApi(fixture());
  assert.equal(api.equals("ex:Distance", "https://example.test/root#Distance", "rootMetric"), true);
  assert.equal(api.equals("ex:Distance", "https://example.test/nested#Distance", "nestedMetric"), true);
  assert.equal(api.equals("ex:Distance", "ex:Distance", "rootMetric", "nestedMetric"), false);
  assert.equal(api.equals("ex:Distance", "https://example.test/root#Distance", "nestedMetric"), false);
});

test("static query API exposes the same namespace-aware expansion and equality operations", () => {
  const tree = fixture();
  assert.equal(fctQueryTreeApi.expandIri(tree, "ex:Distance", "nestedMetric"), "https://example.test/nested#Distance");
  assert.equal(fctQueryTreeApi.equalsIri(tree, "ex:Distance", "https://example.test/nested#Distance", "nestedMetric"), true);
});

test("FCT IRI expansion is a lookup operation and leaves authored CURIEs untouched", () => {
  const tree = fixture();
  const before = JSON.stringify(tree);
  const api = createFctQueryIriApi(tree);
  assert.equal(api.expand("ex:Distance", "nestedMetric"), "https://example.test/nested#Distance");
  assert.equal(JSON.stringify(tree), before);
});


test("live/static FCT query API exposes the shared semantic equals method", () => {
  const tree = fixture();
  assert.equal(fctQueryTreeApi.equals(tree, "ex:Distance", "https://example.test/nested#Distance", "nestedMetric"), true);
});

test("static FCT API parses XML into a namespace-preserving query tree", () => {
  const tree = parseFctAuthoringTree(`<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:ex="https://example.test/root#">
    <metric id="rootMetric" iri="ex:Distance"/>
    <axis id="nested" xmlns:ex="https://example.test/nested#">
      <metric id="nestedMetric" iri="ex:Distance"/>
    </axis>
  </query>`);
  const api = createFctQueryIriApi(tree);
  assert.equal(api.expand("ex:Distance", "rootMetric"), "https://example.test/root#Distance");
  assert.equal(api.expand("ex:Distance", "nestedMetric"), "https://example.test/nested#Distance");
  assert.equal(api.equals("ex:Distance", "https://example.test/nested#Distance", "nestedMetric"), true);
});

test("generated prefixes are isolated between independent FCT IRI contexts", () => {
  const first = createFctIriContext();
  const generated = first.compact("urn:context-one#Distance");
  assert.ok(generated);
  const second = createFctIriContext();
  assert.equal(second.expand(generated), generated);
  assert.equal(second.expand("urn:context-one#Distance"), "urn:context-one#Distance");
});
