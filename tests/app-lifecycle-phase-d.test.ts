import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createMaestroProviderDiscoveryController,
  createMaestroProviderInstanceController,
  selectProviderMatches,
  type ProviderMatches,
} from "../src/lib/app-lifecycle/providers";
import { createMaestroProviderCatalogController, selectProviderCatalog } from "../src/lib/app-lifecycle/provider-catalog";

const approved: ProviderMatches = {
  providers: [{ uri: "urn:provider:facet", property: "urn:prop:label", icon: "tags",
    widget: "urn:widget:facet", label: "Facet widget", shapeUri: "urn:shape:facet", stylesheet: "<xsl:stylesheet/>" }],
};
const noMatches: ProviderMatches = { providers: [] };
const scoped = (controller: ReturnType<typeof createMaestroProviderDiscoveryController>, key = "q1", applicability = "graph+focus+label") =>
  selectProviderMatches(controller.getSnapshot(), key, applicability);
function ready() {
  const controller = createMaestroProviderDiscoveryController();
  controller.start();
  controller.send({ type: "DISCOVERY_STARTED", requestKey: "q1", applicabilityKey: "graph+focus+label", evidenceKey: "{}" });
  controller.send({ type: "DISCOVERY_RESOLVED", requestKey: "q1", matches: approved, evidenceKey: "{}" });
  return controller;
}

test("generic provider applicability is authorized only by SHACL and approval results", () => {
  const controller = createMaestroProviderDiscoveryController(); controller.start();
  assert.equal(scoped(controller).providers.length, 0);
  controller.send({ type: "DISCOVERY_STARTED", requestKey: "q1", applicabilityKey: "graph+focus+label", evidenceKey: "{}" });
  assert.equal(scoped(controller).phase, "discovering");
  assert.equal(scoped(controller).providers.length, 0);
  controller.send({ type: "DISCOVERY_PROVIDERS_RESOLVED", requestKey: "q1", providers: approved.providers });
  assert.equal(scoped(controller).providers[0]?.property, "urn:prop:label");
  controller.send({ type: "DISCOVERY_RESOLVED", requestKey: "q1", matches: approved, evidenceKey: "{}" });
  assert.equal(scoped(controller).phase, "ready");
  controller.stop();
});

test("new focus, graph, or provider-query scope immediately hides an old provider", () => {
  const controller = ready();
  assert.equal(scoped(controller, "q2", "other-graph+focus").providers.length, 0);
  controller.send({ type: "DISCOVERY_STARTED", requestKey: "q2", applicabilityKey: "other-graph+focus", evidenceKey: "{}" });
  assert.equal(scoped(controller, "q2", "other-graph+focus").providers.length, 0);
  controller.send({ type: "DISCOVERY_RESOLVED", requestKey: "q1", matches: approved, evidenceKey: "{}" });
  assert.equal(scoped(controller, "q2", "other-graph+focus").phase, "discovering");
  controller.send({ type: "DISCOVERY_RESOLVED", requestKey: "q2", matches: noMatches, evidenceKey: "{}" });
  assert.equal(scoped(controller, "q2", "other-graph+focus").phase, "empty");
  controller.stop();
});

test("same-scope provider refresh retains only previously validated provider metadata", () => {
  const controller = ready();
  controller.send({ type: "DISCOVERY_STARTED", requestKey: "q2", applicabilityKey: "graph+focus+label", evidenceKey: "{}" });
  assert.equal(scoped(controller, "q2").providers.length, 1);
  controller.send({ type: "DISCOVERY_RESOLVED", requestKey: "q2", matches: noMatches, evidenceKey: "{}" });
  assert.equal(scoped(controller, "q2").providers.length, 0);
  assert.equal(scoped(controller, "q2").phase, "empty");
  controller.stop();
});

test("a new applicability scope invalidates prior provider metadata", () => {
  const controller = ready();
  assert.equal(scoped(controller, "q2", "changed-query").providers.length, 0);
  controller.send({ type: "DISCOVERY_STARTED", requestKey: "q2", applicabilityKey: "changed-query", evidenceKey: "{}" });
  controller.send({ type: "DISCOVERY_RESOLVED", requestKey: "q2", matches: noMatches, evidenceKey: "{}" });
  assert.equal(scoped(controller, "q2", "changed-query").phase, "empty");
  controller.stop();
});

test("approval revision and logout close provider discovery, failures fail closed", () => {
  const controller = ready();
  assert.equal(scoped(controller, "q2", "new-approval-revision").providers.length, 0);
  controller.send({ type: "DISCOVERY_STARTED", requestKey: "q2", applicabilityKey: "new-approval-revision", evidenceKey: "{}" });
  controller.send({ type: "DISCOVERY_FAILED", requestKey: "q2", error: "SHACL unavailable" });
  assert.equal(scoped(controller, "q2", "new-approval-revision").phase, "failed");
  assert.equal(scoped(controller, "q2", "new-approval-revision").providers.length, 0);
  controller.send({ type: "DISCOVERY_INACTIVE" });
  assert.equal(scoped(controller, "", "").phase, "inactive");
  controller.stop();
});

test("per-widget actor follows applicability, loading, failure and ready", () => {
  const controller = createMaestroProviderInstanceController(); controller.start();
  controller.send({ type: "INSTANCE_APPLICABLE", identity: "facet|urn:prop:label" });
  controller.send({ type: "INSTANCE_LOADING", identity: "facet|urn:prop:label" });
  assert.equal(controller.getSnapshot().value, "loading");
  controller.send({ type: "INSTANCE_READY", identity: "previous-other-widget" });
  assert.equal(controller.getSnapshot().value, "loading");
  controller.send({ type: "INSTANCE_FAILED", identity: "facet|urn:prop:label", error: "Provider timeout" });
  assert.equal(controller.getSnapshot().value, "failed");
  controller.send({ type: "INSTANCE_LOADING", identity: "facet|urn:prop:label" });
  controller.send({ type: "INSTANCE_READY", identity: "facet|urn:prop:label" });
  assert.equal(controller.getSnapshot().value, "ready");
  controller.stop();
});

test("Providers catalog distinguishes FCT waiting, XSLT rendering, ready and empty", () => {
  const c = createMaestroProviderCatalogController(); c.start();
  c.send({ type: "CATALOG_WAITING", key: "query-a|policies" });
  assert.equal(selectProviderCatalog(c.getSnapshot(), "query-a|policies").loading, true);
  c.send({ type: "CATALOG_STARTED", key: "query-a|policies" });
  c.send({ type: "CATALOG_RENDERING", key: "query-a|policies" });
  assert.equal(selectProviderCatalog(c.getSnapshot(), "query-a|policies").phase, "rendering");
  c.send({ type: "CATALOG_RESOLVED", key: "query-a|policies", html: "<article>Policy</article>", count: 1 });
  assert.equal(selectProviderCatalog(c.getSnapshot(), "query-a|policies").html, "<article>Policy</article>");
  assert.equal(selectProviderCatalog(c.getSnapshot(), "query-b|formats").html, "");
  c.send({ type: "CATALOG_STARTED", key: "query-b|formats" });
  c.send({ type: "CATALOG_RESOLVED", key: "query-b|formats", html: "", count: 0 });
  assert.equal(selectProviderCatalog(c.getSnapshot(), "query-b|formats").phase, "empty");
  c.stop();
});

test("late old Providers responses cannot overwrite current results; cancel is sticky", () => {
  const c = createMaestroProviderCatalogController(); c.start();
  c.send({ type: "CATALOG_STARTED", key: "old" });
  c.send({ type: "CATALOG_STARTED", key: "new" });
  c.send({ type: "CATALOG_RESOLVED", key: "old", html: "stale", count: 1 });
  c.send({ type: "CATALOG_FAILED", key: "old", error: "stale failure" });
  assert.equal(selectProviderCatalog(c.getSnapshot(), "new").phase, "resolving");
  c.send({ type: "CATALOG_CANCELLED", key: "new" });
  assert.equal(selectProviderCatalog(c.getSnapshot(), "new").phase, "cancelled");
  c.send({ type: "CATALOG_RESOLVED", key: "new", html: "late", count: 1 });
  // Important: a late response after cancellation must never revive a catalog.
  assert.equal(selectProviderCatalog(c.getSnapshot(), "new").html, "");
  c.stop();
});

test("Strict Mode restarts and separate workspaces recreate empty actors", () => {
  const c = ready(); const other = createMaestroProviderDiscoveryController(); other.start();
  assert.equal(scoped(other).providers.length, 0);
  c.stop(); c.start();
  assert.equal(scoped(c).providers.length, 0);
  const providerCatalog = createMaestroProviderCatalogController(); providerCatalog.start();
  providerCatalog.send({ type: "CATALOG_STARTED", key: "x" });
  providerCatalog.stop(); providerCatalog.start();
  assert.equal(selectProviderCatalog(providerCatalog.getSnapshot(), "x").phase, "waitingForResults");
  providerCatalog.stop(); c.stop(); other.stop();
});
