import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findTemporalPropertyCarrier } from "../src/lib/temporal-property-carrier.ts";

const source = readFileSync(new URL("../src/canvas/left/personal-date-facet.tsx", import.meta.url), "utf8");
const isDateProperty = node => (node.name === "property" || node.name === "property-of") && node.iri === "http://purl.org/dc/terms/created";

test("Calendar carrier lookup returns the owning date property when Results is nested inside it", () => {
  const property = { name: "property", iri: "http://purl.org/dc/terms/created" };
  const view = { name: "view" };
  assert.equal(findTemporalPropertyCarrier(property, [view], isDateProperty), property);
});

test("Calendar carrier lookup returns the sibling date property when Results is at the same scope", () => {
  const parent = { name: "query", iri: "" };
  const property = { name: "property", iri: "http://purl.org/dc/terms/created" };
  const view = { name: "view" };
  assert.equal(findTemporalPropertyCarrier(parent, [property, view], isDateProperty), property);
});

test("both Calendar query builders use the shared parent-or-sibling carrier lookup", () => {
  assert.match(source, /findTemporalPropertyCarrier\(viewParent, viewSiblings \?\? \[\], matchesProperty\)/);
  assert.match(source, /findTemporalPropertyCarrier\(parent, Array\.from\(parent\.children\), matchesProperty\)/);
});
