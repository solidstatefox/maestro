import test from "node:test";
import assert from "node:assert/strict";
import { buildVirtuosoPragmas, DEFAULT_VIRTUOSO_INFERENCE } from "../src/lib/virtuoso-query-pragmas";

test("Virtuoso inference has no assumed default; only explicit rule sets are emitted", () => {
  assert.equal(DEFAULT_VIRTUOSO_INFERENCE, "");
  assert.equal(buildVirtuosoPragmas({}, false).some(item => item.name === "input:inference"), false);
  assert.equal(buildVirtuosoPragmas({ inference: "none" }, false).some(item => item.name === "input:inference"), false);
  assert.deepEqual(buildVirtuosoPragmas({ inference: "urn:custom:rules" }, false).find(item => item.name === "input:inference"), {
    name: "input:inference", value: "urn:custom:rules",
  });
});

test("disabled Same As and IFP settings emit no Virtuoso-only directives", () => {
  const defaults = buildVirtuosoPragmas({}, false);
  assert.equal(defaults.some(item => item.name === "input:same-as"), false);
  assert.equal(defaults.some(item => item.name === "input:ifp"), false);
  assert.equal(buildVirtuosoPragmas({ "same-as": "SAME_AS_OFF", ifp: "IFP_OFF" }, false)
    .some(item => item.name === "input:same-as" || item.name === "input:ifp"), false);
});

test("explicit enabled Same As and IFP options preserve their enum values", () => {
  for (const value of ["SAME_AS_S", "SAME_AS_O", "SAME_AS_S_O", "SAME_AS", "SAME_AS_P"]) {
    assert.equal(buildVirtuosoPragmas({ "same-as": value }, false).find(item => item.name === "input:same-as")?.value, value);
  }
  for (const value of ["IFP_S", "IFP_O", "IFP"]) {
    assert.equal(buildVirtuosoPragmas({ ifp: value }, false).find(item => item.name === "input:ifp")?.value, value);
  }
});

test("Virtuoso sponger pragmas are explicit and scoped by the caller", () => {
  assert.equal(buildVirtuosoPragmas({ sponger: "soft" }, true).find(item => item.name === "get:soft")?.value, "soft");
  assert.equal(buildVirtuosoPragmas({ sponger: "replace" }, true).find(item => item.name === "get:soft")?.value, "replace");
  assert.equal(buildVirtuosoPragmas({ sponger: "grab-all" }, true).find(item => item.name === "input:grab-limit")?.value, "100");
  const seeAlso = buildVirtuosoPragmas({ sponger: "grab-seealso" }, true);
  assert.equal(seeAlso.filter(item => item.name === "input:grab-seealso").length, 2);
  const everything = buildVirtuosoPragmas({ sponger: "grab-everything" }, true);
  assert.equal(everything.find(item => item.name === "input:grab-limit")?.value, "500");
  assert.equal(everything.some(item => item.name === "input:grab-intermediate"), true);
  assert.equal(buildVirtuosoPragmas({ sponger: "grab-all" }, false).some(item => item.name.startsWith("input:grab-")), false);
});
