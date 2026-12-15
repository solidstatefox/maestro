import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const reads = fs.readFileSync("src/lib/personal-sparql-reads.ts", "utf8");
const probes = fs.readFileSync("src/lib/provider-population-probe.ts", "utf8");
const cache = fs.readFileSync("src/lib/perspective-discovery-cache.ts", "utf8");

test("Perspective declaration catalog is cached by authenticated personal graph scope", () => {
  assert.match(reads, /personalShaclCacheScope\(personal\)/);
  assert.match(reads, /declarationIdentity\s*=\s*JSON\.stringify\(\[personalShaclCacheScope\(personal\),personal\.base,boundedLimit\]\)/);
  assert.match(reads, /getOrLoadPerspectiveDiscovery\("declarations:"\s*\+\s*declarationIdentity,\s*60_000/);
  assert.match(reads, /sharedSignal\s*=>\s*personalSelect\(graphs\s*=>\s*buildViewDiscoverySparql/);
  assert.match(reads, /readClientPolicyApprovals\(\[\.\.\.byProvider\.keys\(\)\]/);
});

test("Perspective population applicability cache includes query and executable provider inputs", () => {
  assert.match(probes, /canonicalQueryIdentityXml\(queryXml\)/);
  assert.match(probes, /personalShaclCacheScope\(personal\)/);
  assert.match(probes, /personal\.addr,\s*addr/);
  assert.match(probes, /providerUri,\s*shapeUri,\s*stylesheet/);
  assert.match(probes, /value\s*=>\s*value\s*\?\s*60_000\s*:\s*5_000/);
  assert.match(probes, /probeProviderPopulationUncached\(queryXml,shapeUri,stylesheet,providerUri/);
});

test("Discovery cache clears memory and persisted entries on session/auth changes", () => {
  assert.match(cache, /window\.addEventListener\("maestro:personal-session-cleared",clearPerspectiveDiscoveryCache\)/);
  assert.match(cache, /window\.addEventListener\("maestro:auth-bootstrap-updated",clearPerspectiveDiscoveryCache\)/);
  assert.match(cache, /export function clearPerspectiveDiscoveryCache\(\)/);
  assert.match(cache, /maestroStorageRemove\(key\)/);
});
