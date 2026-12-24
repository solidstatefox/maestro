const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { Parser } = require("n3");

test("Calendar provider script is valid JavaScript in its RDF source", () => {
  const quads = new Parser().parse(fs.readFileSync("graph/shacl-policies/calendar/provider.ttl", "utf8"));
  const widget = "gttp://ggg.maestro.ecosys/ns/ui#TemporalFacet";
  const template = quads.find(q =>
    q.subject.value === widget &&
    q.predicate.value === "gttp://ggg.maestro.ecosys/ns/ui#templateContent"
  )?.object.value;
  assert.ok(template, "Calendar XSLT template must be present");
  const script = template.match(/<script\\b[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/script>/i)?.[1];
  assert.ok(script, "Calendar script must be embedded as a CDATA source block");
  assert.doesNotThrow(() => new vm.Script(script), "Calendar script must parse before browser activation");
});

test("provider script activation decodes XML text and replaces the comment through its parent", () => {
  const source = fs.readFileSync("src/lib/maestro-provider-dom.ts", "utf8");
  assert.match(source, /parseFromString\\([\\s\\S]*?application\\/xml/);
  assert.match(source, /executable\\.textContent = parserError \\? source : decoded\\.documentElement\\.textContent/);
  assert.match(source, /const parent = marker\\.parentNode;[\\s\\S]*?parent\\.replaceChild\\(executable, marker\\)/);
  assert.doesNotMatch(source, /marker\\.replaceWith\\(executable\\)/);
});
