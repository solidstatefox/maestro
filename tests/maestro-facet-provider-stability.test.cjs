const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const read = path => fs.readFileSync(path, "utf8");

test("facet render readiness uses a lightweight token and a stable callback", () => {
  const source = read("src/canvas/left/personal-facet-provider.tsx");
  assert.doesNotMatch(source, /JSON\.stringify\(\[stylesheet, providerUri, componentUrn, queryXml, resultXml/);
  assert.match(source, /const renderIdentity = useMemo\(\(\) => \(\{\}\)/);
  assert.match(source, /const onRendered = useCallback\(\(\) => setRendered\(\{identity:renderIdentityRef\.current,ready:true\}\), \[\]\)/);
});

test("provider host keeps the latest rendered callback without making it an execution dependency", () => {
  const source = read("src/components/ui/maestro-provider-host.tsx");
  assert.match(source, /const renderedCallback=useRef\(onRendered\)/);
  assert.match(source, /renderedCallback\.current=onRendered/);
  const dependencyStart = source.indexOf("}, [providerUri");
  const dependencies = source.slice(dependencyStart, source.indexOf("]);", dependencyStart) + 3);
  assert.doesNotMatch(dependencies, /\bonRendered\b/);
  assert.match(source, /renderedCallback\.current\?\.\(\)/);
});

test("selected facet values do not participate in provider discovery request identity or effect dependencies", () => {
  const source = read("src/canvas/left/personal-facet-providers.tsx");
  assert.match(source, /JSON\.stringify\(\[applicabilityKey, options\.refreshRevision \?\? 0\]\)/);
  const dependencies = source.slice(source.indexOf("}, [registry, requestKey"), source.indexOf("]);", source.indexOf("}, [registry, requestKey")) + 3);
  assert.doesNotMatch(dependencies, /\bqueryXml\b/);
  const effect = source.slice(source.indexOf("void discoverClientFacetProviders"), source.indexOf("const selected ="));
  assert.match(effect, /queryXmlRef\.current/);
  assert.match(effect, /provenanceXmlRef\.current/);
});

test("provider discovery and XSLT phases expose opt-in timings", () => {
  const discovery = read("src/lib/client-facet-providers.ts");
  const perf = read("src/lib/record-performance.ts");
  const xslt = read("src/lib/maestro-browser-xslt.ts");
  assert.match(discovery, /facet-provider-discovery-query/);
  assert.match(discovery, /facet-provider-policy-approval/);
  assert.match(perf, /mode === "providers"/);
  assert.match(xslt, /xslt-dynamic-transform-including-compile/);
  assert.match(xslt, /xslt-compiled-sef-render/);
});

test("provider script activation uses exact serialized source before HTML parsing", () => {
  const source = read("src/lib/maestro-provider-dom.ts");
  assert.match(source, /const raw = script\.textContent \?\? ""/);
  assert.match(source, /const cdata = \/\^\\\\s\*<!\\\\\[CDATA\\\\\[\(\[\\\\s\\\\S\]\*\)\]\\\\\]\\\\>\\\\s\*\$\/\.exec\(raw\)/);
  assert.doesNotMatch(source, /serializedScriptSources/);
  assert.match(source, /executable\.textContent = source/);
});
