const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { Parser } = require("n3");

test("Calendar provider script is valid JavaScript in its RDF source", () => {
  const quads = new Parser().parse(fs.readFileSync("graph/shacl-policies/calendar/provider.ttl", "utf8"));
  const widget = "gttp://ggg.maestro.ecosys/shacl/widget#TemporalFacet";
  const template = quads.find(q =>
    q.subject.value === widget &&
    q.predicate.value === "gttp://ggg.maestro.ecosys/ns/ui#templateContent"
  )?.object.value;
  assert.ok(template, "Calendar XSLT template must be present");
  const script = template.match(/<script\b[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/script>/i)?.[1];
  assert.ok(script, "Calendar script must be embedded as a CDATA source block");
  assert.doesNotThrow(() => new vm.Script(script), "Calendar script must parse before browser activation");
  assert.doesNotMatch(script, /const document = parseXml\(rendered\)/,
    "Date-picker render must not shadow the browser document while creating XML state");
  assert.match(script, /const renderedDocument = parseXml\(rendered\)/);
});

test("provider script activation preserves raw JavaScript entities and replaces comment markers through their parent", () => {
  const source = fs.readFileSync("src/lib/maestro-provider-dom.ts", "utf8");
  assert.ok(source.includes('const raw = script.textContent ?? ""'));
  assert.ok(source.includes("const cdata = /^\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*$/.exec(raw)"));
  assert.ok(!source.includes("serializedScriptSources"));
  assert.ok(!source.includes('createElement("textarea")'));
  assert.ok(!source.includes("decoder.innerHTML = source"));
  assert.ok(source.includes("executable.textContent = source"));
  assert.ok(source.includes("maestro:provider-script-error"));
  assert.ok(source.includes("parent.replaceChild(executable, marker)"));
  assert.ok(!source.includes("marker.replaceWith("));
  const serialized = '<script><![CDATA[const both = left && right; const entity = "&amp;";]]></script>';
  const raw = Array.from(serialized.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi), match => {
    const body = match[1] ?? "";
    const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(body);
    return cdata ? cdata[1] : body;
  })[0];
  assert.equal(raw, 'const both = left && right; const entity = "&amp;";');
  assert.doesNotThrow(() => new vm.Script(raw));
});

test("Calendar and Tag Cloud query templates win over their generic context render templates", () => {
  const calendar = fs.readFileSync("graph/shacl-policies/calendar/provider.ttl", "utf8");
  const tagCloud = fs.readFileSync("graph/shacl-policies/tag-cloud/provider.ttl", "utf8");
  assert.match(calendar, /template match="\/mctx:context\[mctx:compiled\]" priority="2"/);
  assert.match(tagCloud, /template match="\/mctx:context\[mctx:compiled\]" priority="2"/);
  assert.match(calendar, /xmlns:h="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.match(tagCloud, /xmlns:h="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.match(calendar, /<xsl:output method="xml"[^>]*cdata-section-elements="h:script"/);
  assert.match(tagCloud, /<xsl:output method="html"[^>]*cdata-section-elements="h:script"/);
});

test("Tag Cloud provider script remains parseable and uses the shared raw-script activation path", () => {
  const quads = new Parser().parse(fs.readFileSync("graph/shacl-policies/tag-cloud/provider.ttl", "utf8"));
  const widget = "gttp://ggg.maestro.ui/widget/tag-cloud";
  const template = quads.find(q =>
    q.subject.value === widget &&
    q.predicate.value === "gttp://ggg.maestro.ecosys/ns/ui#templateContent"
  )?.object.value;
  assert.ok(template, "Tag Cloud XSLT template must be present");
  const start = template.indexOf("<script><![CDATA[");
  const end = template.indexOf("]]></script>", start);
  assert.ok(start >= 0 && end > start, "Tag Cloud script must be embedded as a CDATA source block");
  const script = template.slice(start + "<script><![CDATA[".length, end);
  assert.doesNotThrow(() => new vm.Script(script), "Tag Cloud script must parse before browser activation");
});

test("Calendar query compilation carries script markup without activating it during query compilation", () => {
  const source = fs.readFileSync("src/lib/provider-xslt-query.ts", "utf8");
  assert.match(source, /transformWithMaestroSaxon\(stylesheet, compiled\.xml, \{ signal, providerExecutableMarkup: true \}\)/);
  assert.match(source, /executable markup is activated only by the approved provider host/);
  assert.match(source, /Provider query XSLT returned malformed XML/);
  assert.match(source, /instead of <query-request>/);
});

test("XSLT sandbox comment removal preserves source offsets for diagnostics", () => {
  const source = fs.readFileSync("src/lib/maestro-browser-xslt.ts", "utf8");
  assert.match(source, /function preserveLineColumnsAsSpaces/);
  assert.match(source, /preserveLineColumnsAsSpaces\(match\)/);
  assert.match(source, /preserveLineColumnsAsSpaces\(comment\)/);
});


test("approved provider host activates scripts without a script-permission lookup", () => {
  const host = fs.readFileSync("src/components/ui/maestro-provider-host.tsx", "utf8");
  const dom = fs.readFileSync("src/lib/maestro-provider-dom.ts", "utf8");
  assert.doesNotMatch(host, /readClientProviderScriptPermissions|changeProviderScriptPermission|provider-script-permission-changed|Review script permission/);
  assert.match(host, /mountMaestroProviderHtml\(componentUrn, markup\)/);
  assert.doesNotMatch(dom, /allowScripts|application\/x-maestro-inert/);
  assert.match(dom, /parent\.replaceChild\(executable, marker\)/);
  assert.match(host, /if \(!approved \|\| !foregroundReady \|\| !foregroundCoordinator\) return;/,
    "independent provider approval and foreground ownership remain required");
});
