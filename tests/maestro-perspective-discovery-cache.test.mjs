import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const reads = fs.readFileSync("src/lib/personal-sparql-reads.ts", "utf8");
const probes = fs.readFileSync("src/lib/provider-population-probe.ts", "utf8");

test("Perspective declaration catalog is cached by personal graph scope, not query serialization", () => {
  assert.match(reads, /personalShaclCacheScope\(personal\)/);
  assert.match(reads, /"perspective-provider-declarations"/);
  assert.match(reads, /sharedSignal => personalSelect\(graphs=>buildViewDiscoverySparql/);
  assert.match(reads, /signal,"values",60_000\)/);
  assert.match(reads, /readClientPolicyApprovals\(\[\.\.\.byProvider\.keys\(\)\]/);
});

test("Perspective population applicability is cached by canonical query and executable provider inputs", () => {
  assert.match(probes, /canonicalQueryIdentityXml\(queryXml\)/);
  assert.match(probes, /personalShaclCacheScope\(personal\)/);
  assert.match(probes, /providerUri, shapeUri, stylesheet/);
  assert.match(probes, /value \? 60_000 : 5_000/);
  assert.match(probes, /maestro:personal-session-cleared/);
  assert.match(probes, /maestro:auth-bootstrap-updated/);
  assert.match(probes, /probeProviderPopulationUncached\(queryXml, shapeUri, stylesheet, providerUri/);
});
