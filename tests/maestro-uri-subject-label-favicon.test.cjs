const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const read = path => fs.readFileSync(path, "utf8");

test("FCT URI label lookup projects subject existence independently of label presence", () => {
  const route = read("src/app/proxy/api/fct/route.ts");
  const labels = read("src/lib/uri-labels.ts");
  const parser = read("src/canvas/utils/fct-response.ts");
  assert.match(route, /EXISTS\s*\{\s*\?s \?anyPredicate \?anyObject\s*\}\s+AS \?isSubject/);
  assert.match(route, /labels\.isSubject\?\.set\(subject, isSubject === "true" \|\| isSubject === "1"\)/);
  assert.match(parser, /column\.attributes\?\.isSubject/);
  assert.match(parser, /isSubject === undefined \? \{\} : \{ isSubject \}/);
  assert.match(labels, /uriToIsSubject\.set\(subjectStatusKey\(uri\), isSubject\)/);
  assert.doesNotMatch(parser, /setObservationQueryAddr\s*\(/);
  assert.match(labels, /subjectStatus === false[\s\S]*?return uri/);
});

test("default Record formatter gates favicon rendering on exact URI-label equality", () => {
  const pane = read("src/canvas/right/pane.tsx");
  const labels = read("src/lib/uri-labels.ts");
  assert.match(pane, /const label = toLabel\(value\.value, undefined, knownUriIsSubject\(value\.value\)\);[\s\S]*?if \(!sharesSubjectDomain && value\.value === label\)[\s\S]*?icons\.duckduckgo\.com\/ip3/);
  assert.match(labels, /export function knownUriIsSubject\(uri: string\): boolean \| undefined/);
});
