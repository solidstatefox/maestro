import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Graph Server metadata retries one failed operation without restarting discovery", () => {
  const metadata = read("src/lib/server-metadata.ts");
  const storage = read("src/lib/maestro-storage.ts");
  assert.match(metadata, /GRAPH_SERVER_METADATA_MAX_RETRIES = 1/);
  assert.match(metadata, /attempt >= GRAPH_SERVER_METADATA_MAX_RETRIES/);
  assert.match(metadata, /retryMetadataOperation\(\(\) => select\(endpoint, define/);
  assert.match(metadata, /retryMetadataOperation\(\(\) => maestroStorageGetPersistent/);
  assert.match(metadata, /retryMetadataOperation\(\(\) => readPersistedGraphServerMetadata/);
  assert.match(metadata, /retryMetadataOperation\(\(\) => persistGraphServerMetadata/);
  assert.match(metadata, /validated Personal Graph record remains usable/);
  assert.match(metadata, /A failed local read is a cache miss/);
  assert.match(metadata, /metadataDigest/);
  assert.match(storage, /initializeMaestroStorage\(retryUnavailable = false\)/);
  assert.match(storage, /retryUnavailable && !indexedDbAvailable/);
  assert.match(storage, /if \(!retryUnavailable\) browserLog\.warn/);
});

test("View diagnostics are driven by activated query/population resources, not hover discovery", () => {
  const approvals = read("src/lib/app-lifecycle/pending-approvals.ts");
  const provenance = read("src/lib/client-provider-provenance.ts");
  const appbar = read("src/canvas/top/appbar-pane.tsx");
  const hover = read("src/canvas/top/view-diagnostics-hover.tsx");
  const diagnostics = read("src/lib/client-provider-diagnostics.ts");
  assert.match(provenance, /pendingApprovalController\.match\(context\.queryXml,policies,context\.record\)/);
  assert.match(approvals, /getActiveMatches\(queryXml\?:string\)/);
  assert.match(appbar, /getActiveMatches\(workspace\.queryXml\)/);
  assert.match(appbar, /readClientProviderDiagnostics\(uris,controller\.signal,diagnosticsScopeKey\)/);
  assert.match(appbar, /workspace\.policyApprovalRevision/);
  assert.doesNotMatch(hover, /readClientProviderDiagnostics|useEffect/);
  assert.match(diagnostics, /diagnosticsCache/);
  assert.match(diagnostics, /const missing = requested\.filter/);
  assert.match(diagnostics, /mui:ClassPolicy/);
  assert.match(diagnostics, /mui:Provider/);
});

test("Sunburst host retains the full saved-frame, fit, resize, and accessibility lifecycle", () => {
  const host = read("src/canvas/left/facet-presentation.tsx");
  const bounds = read("src/lib/facet-frame-bounds.ts");
  for (const token of [
    "providerStorage", "frameBoundsRef", "readFrameBounds", "persistFrame",
    "ResizeObserver", "MutationObserver", "document.fonts", "requestAnimationFrame",
    "getScreenCTM", "getBBox", "new DOMPoint", "resizeFrameEdge", "resizeFrameCorner",
    "setPointerCapture", "onPointerCancel", "onLostPointerCapture", "onKeyDown",
    "aria-label", "sanitizeMarkup", "data-facet-label-style",
  ]) assert.ok(host.includes(token), `missing Sunburst lifecycle feature: ${token}`);
  assert.match(bounds, /clampScale/);
  assert.match(bounds, /scale:clampScale/);
  assert.match(bounds, /includePaint/);
  assert.match(bounds, /resizeFrameCorner/);
  assert.match(bounds, /resizeFrameEdge/);
  assert.match(host, /max-w-full/);
  assert.match(host, /maestro-sunburst-label-/);
});

test("Both Sunburst XSLT providers preserve the approved label contract and hierarchy geometry", () => {
  for (const path of ["graph/sunburst/provider.ttl", "graph/sunburst-chartkit/provider.ttl"]) {
    const ttl = read(path);
    assert.match(ttl, /data-facet-label-style="arc"/);
    assert.match(ttl, /data-facet-label-style="radial"/);
    assert.doesNotMatch(ttl, /data-facet-mode-select|data-facet-mode=/);
    assert.match(ttl, /name="max-depth" select="min\(\(5,/);
    assert.match(ttl, /name="outer-radius" select="min\(\(144,/);
    assert.match(ttl, /<g transform="scale\(2\.5\)">/);
    assert.match(ttl, /labels-only/);
    assert.match(ttl, /aria-label=/);
  }
});


test("Graph Server metadata writes every discovery batch under one stable metadataDigest", () => {
  const metadata = read("src/lib/server-metadata.ts");
  assert.match(metadata, /const metadataDigest = await digestText\(endpoint \+ "\\n" \+ discoveredAt\)/);
  assert.match(metadata, /onCheckpoint\?: \(metadata: GraphServerMetadata\) => Promise<void>/);
  assert.match(metadata, /await persistCheckpoint\(\[\]\)/);
  assert.match(metadata, /await persistCheckpoint\(completed\)/);
  assert.match(metadata, /registryEntries: \[\.\.\.registryEntries\]/);
  assert.doesNotMatch(metadata, /digestText\(JSON\.stringify\(payload\)\)/);
  assert.match(metadata, /metadataDigest identifies the discovery run/);
});

test("Graph Server BIF recovery queries only missing registry indexes and details", () => {
  const metadata = read("src/lib/server-metadata.ts");
  assert.match(metadata, /const missingRegistry = Array\.from\(\{length: count!\}/);
  assert.match(metadata, /\.filter\(index => !registry\.has\(index\)\)/);
  assert.match(metadata, /bifMetadataQuery\(indices,group\.metadataLength,group\.aliasCount\)/);
  assert.match(metadata, /Targeted BIF metadata lookup did not return index/);
  assert.match(metadata, /hydrateMissingBifEntries\(metadata, options\)/);
  assert.match(metadata, /if \(!metadata\.bif\.complete && metadata\.bif\.registryFunctionCount !== undefined\)/);
});
