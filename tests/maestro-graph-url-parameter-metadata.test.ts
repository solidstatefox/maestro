import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const graph = (name: string) => readFileSync(join(process.cwd(), "graph", name), "utf8");
const manifest = JSON.parse(graph("manifest.json")) as Record<string, string>;

test("Wikidata and Virtuoso Hydra URL parameter metadata is loaded by the graph manifest", () => {
  for (const file of [
    "wikidata-url-parameters.ttl",
    "wikidata-scholarly-url-parameters.ttl",
    "virtuoso-url-parameters.ttl",
  ]) {
    assert.equal(manifest[file], "graphs", `${file} must be loaded into the graphs dataset`);
  }
});

test("both WDQS endpoints expose their documented timeout parameter", () => {
  const standard = graph("wikidata-url-parameters.ttl");
  const scholarly = graph("wikidata-scholarly-url-parameters.ttl");
  assert.match(standard, /featured#wikidata>/);
  assert.match(standard, /query-next\.wikidata\.org\/sparql\{\?timeout\}/);
  assert.match(scholarly, /featured#wikidata-scholarly>/);
  assert.match(scholarly, /query-scholarly-next\.wikidata\.org\/sparql\{\?timeout\}/);
  assert.match(standard, /schema:defaultValue "60s"/);
  assert.match(scholarly, /schema:defaultValue "60s"/);
});

test("Virtuoso metadata describes its endpoint extensions and keeps DEFINE pragmas distinct from URL params", () => {
  const virtuoso = graph("virtuoso-url-parameters.ttl");
  for (const parameter of ["timeout", "maxrows", "debug", "format", "qtxt"]) {
    assert.match(virtuoso, new RegExp(`hydra:variable "${parameter}"`));
  }
  for (const pragma of ["input:inference", "input:same-as", "input:ifp", "input:grab-all", "input:grab-seealso"]) {
    assert.match(virtuoso, new RegExp(`rdfs:label "${pragma}"`));
  }
  assert.match(virtuoso, /featured#isric>/);
  assert.match(virtuoso, /virtuoso\.isric\.org\/sparql/);
  assert.match(virtuoso, /not URL parameters/);
});
