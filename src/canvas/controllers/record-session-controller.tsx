"use client";
import { isRecordFocus } from "@/lib/record-focus";
import { parseFctResponse } from "@/canvas/utils/fct-response";
import { clientRecordPolicyResponse } from "@/lib/client-record-policies";
import { setClientRecordStatus } from "@/lib/client-status-writes";
import { browserLog } from "@/lib/maestro-client-logging";


import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRecordSessionState } from "@/canvas/controllers/record-session-state";
import { useRecordValidationState, validateRecordSnapshot } from "@/canvas/right/validator";
import { loadRecordDescription } from "@/canvas/controllers/record-description-loader";
import { recordFacetProjectionFromQuery } from "@/lib/record-query-projection";
import { persistLinkedDataRecordImport } from "@/lib/linked-data-import";
import type { RecordPaneWorkspace } from "@/canvas/controllers/workspace-interfaces";
import type { RecordSessionDescriptor, RecordSessionsController } from "@/canvas/controllers/record-session-model";
import { initialBlankNodeFamily, materializeBlankNodeRecord, type RecordValueTerm } from "@/lib/bnode";
import { loadBlankNodeRecord } from "@/lib/bnode/client-record";
import { useMaestroComponentRetry } from "@/lib/maestro-component-retry";
import { cachedFetchFct, maestroQueryFetch } from "@/lib/client-query-cache";
import { readRecordGraphAuthors } from "@/lib/record-authors";
import { recordGraphFctQuery, loadCompleteRecordGraphList } from "@/lib/record-graph-marshalling";
import { readRecordGraphDiscoveryLimits } from "@/lib/record-graph-limits";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { loadSharedUriLabels } from "@/lib/uri-labels";
import { downloadRecordDescribeSnapshot, recordDownloadTitle } from "@/canvas/right/record";
import type { RecordExportFormat } from "@/canvas/right/record-export";
import { transformMaestroRecordXslt } from "@/lib/maestro-xslt";
import { queryDigest } from "@/canvas/controllers/personal-record-status";
import type { RecordPolicyOption } from "@/canvas/right/format";

/**
 * A pivot has all the same Record-local state hooks as session 0, but none of
 * Browse's Results subscriptions. Browse owns the identity of session 0;
 * controller-created sessions own independent RDF and format lifetimes.
 *
 * The normal RightCanvasPanel consumes this adapter without a second Record
 * renderer. The immutable FCT SELECT snapshot is built by the same loader
 * used by Browse's Record lifecycle.
 */
export function useRecordPivotWorkspace(
  session: RecordSessionDescriptor,
  controller: RecordSessionsController,
  browse: RecordPaneWorkspace,
): RecordPaneWorkspace {
  const own = useRecordSessionState();
  // Fullscreen pivot controls are initially collapsed independently of
  // policy discovery and automated validation. User expansion is preserved.
  useEffect(() => { own.setRecordControlsOpen(false); }, []); // mount only
  const validation = useRecordValidationState(own.recordLifecycle);
  const [formatEnabled, setFormatEnabled] = useState(browse.recordFormatMemoryEnabled() && browse.recordFormatEnabled);
  const { identity } = session;
  const selectedUri = identity.value;
  const recordTermType = identity.termType;
  // An RDFa pivot is a real Record visit, not necessarily a Results-page
  // selection. The controller requests the ordinary ViewRecord transition
  // only when the original live query's Bookmark gate is verified.
  useEffect(() => {
    if (!browse.recordStatus.enabled || !browse.authSession || recordTermType !== "uri" ||
        !/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(selectedUri)) return;
    const request = new AbortController();
    const release = controller.registerRequest(session.id, request);
    void queryDigest(identity.queryXml).then(queryHash => {
      if (request.signal.aborted) return;
      return setClientRecordStatus(queryHash, selectedUri, "Seen", true, request.signal, identity.queryXml);
    }).catch(error => { if (!request.signal.aborted) browserLog.warn("record.seen-transition.failed", error); });
    return () => { request.abort(); release(); };
  }, [session.id, identity.queryXml, selectedUri, recordTermType, browse.recordStatus.enabled, browse.authSession, controller]);
  // Graph discovery is metadata, not a change to the Record SELECT scope.
  // Refresh the description only when the user actually filters by a graph
  // family/author and that filter's underlying graphs change.
  const selectedGraphScope = own.selectedRecordAuthor ||
    (own.selectedRecordGraph ? own.recordGraphs.filter(graph =>
      graph.split("#", 1)[0] === own.selectedRecordGraph).join("\u0000") : "");
  const recordSelectionScope = [session.id, selectedUri, recordTermType,
    identity.datatype ?? "", identity.lang ?? "", identity.bnodeQueryXml ?? "",
    own.selectedRecordGraph, own.selectedRecordAuthor, own.selectedRecordCategory, own.includeLinkedData, own.recordFacetsOnly, selectedGraphScope,
    browse.recordDescriptionQueryLimit, browse.preferredAlphabetLanguage].join("\u0000");
  const retryRecord = useMaestroComponentRetry(`record:${session.id}`);
  const currentRecordDescriptionKey = [recordSelectionScope, retryRecord].join("\u0000");
  useLayoutEffect(() => {
    own.recordLifecycle.selectRecord(currentRecordDescriptionKey);
    own.blankNodeContext.select(currentRecordDescriptionKey, recordTermType);
  }, [own.recordLifecycle, currentRecordDescriptionKey]);
  const requestKeyRef = useRef(currentRecordDescriptionKey);
  requestKeyRef.current = currentRecordDescriptionKey;
  const { describedRecord, describedRecordUri, recordDescriptionSnapshot, selectedRecordGraph,
    selectedRecordAuthor, recordGraphs, recordPolicies, recordPolicy,
    selectedRecordTemplateUri } = own;
  const graphsInSelectedFamily = useMemo(() => recordGraphs.filter(graph =>
    !selectedRecordGraph || graph.split("#", 1)[0] === selectedRecordGraph), [recordGraphs, selectedRecordGraph]);

  // All pending traffic is registered with the session lifecycle. A discarded
  // Shift-click successor cannot repaint its replacement, and Shrink aborts it.
  useEffect(() => {
    if (browse.queryExecutionCancelled) { own.setIsDescribing(false); return; }
    const request = new AbortController();
    const release = controller.registerRequest(session.id, request);
    own.setIsDescribing(true);
    own.setRecordDescriptionError("");
    own.setRecordDescribeIncomplete(false);
    own.setDescribedRecord([]);
    own.setDescribedRecordUri("");
    own.setRecordDescriptionSnapshot(null);
    own.setBlankNodeResponse(null);
    own.setActiveBlankNodeTab(-1);
    own.setFormattedRecordHtml("");
    own.setRecordFormatError("");
    own.setRecordDescriptionPage(0);
    const selectedGraphs = own.selectedRecordAuthor ? [own.selectedRecordAuthor] :
      own.selectedRecordGraph ? recordGraphs.filter(graph => graph.split("#", 1)[0] === own.selectedRecordGraph) : [];
    void (async () => {
      try {
        if (recordTermType !== "bnode" && (own.selectedRecordGraph || own.selectedRecordAuthor) && selectedGraphs.length === 0) {
          throw new Error("No named graphs are available for this Record graph or author.");
        }
        if (recordTermType === "bnode") {
          if (!own.blankNodeContext.begin()) throw new Error("Blank-node Record access was rejected by its XState context.");
          const queryXml = identity.bnodeQueryXml;
          if (!queryXml) throw new Error("This blank-node pivot needs the existing FCT blank-node query.");
          const response = await loadBlankNodeRecord({ queryXml,
            // Explicit URI pivots have no depth. A distant ancestor is not
            // an immediate parent and must never constrain that join.
            immediateParent: identity.bnodeAnchor?.depth === undefined ? identity.bnodeAnchor?.parent : undefined,
            preferredLanguage: browse.preferredAlphabetLanguage,
            retryRevision: retryRecord, signal: request.signal,
            operationClockId: own.recordLifecycle.getClock("description")?.id });
          if (request.signal.aborted) return;
          const { incomplete, query } = response;
          const { records, index } = initialBlankNodeFamily(response.records, selectedUri);
          const initial = own.blankNodeContext.received(currentRecordDescriptionKey, records, incomplete, index);
          const node = records[initial];
          if (!node) throw new Error("No blank-node Record returned for the reconstructed Results scope.");
          own.setBlankNodeResponse({ key: currentRecordDescriptionKey, records });
          own.setActiveBlankNodeTab(initial);
          own.setDescribedRecord(node.rows);
          void loadSharedUriLabels({ addr: browse.queryTree.attributes.addr ?? "", uris: node.rows.filter(row => row.termType === "uri").map(row => row.value), preferredLanguage: browse.preferredAlphabetLanguage, signal: request.signal }).catch(() => {});
          own.setRecordDescriptionSnapshot({ key: currentRecordDescriptionKey, uri: selectedUri,
            xml: materializeBlankNodeRecord(node, incomplete), incomplete });
          own.setDescribedRecordUri(selectedUri);
          own.setRecordDescribeIncomplete(incomplete);
          own.setRecordDebug(current => ({ ...current, xml: response.sourceXml, compiledSparql: response.compiledSparql, sparql: query }));
        } else {
          let data = await loadRecordDescription({ queryXml: identity.queryXml,
            value: selectedUri, termType: recordTermType, datatype: identity.datatype,
            lang: identity.lang, typeFilter: own.selectedRecordCategory || undefined, includeLinkedData: own.includeLinkedData,
            facetProjection: own.recordFacetsOnly && recordTermType === "uri" ? recordFacetProjectionFromQuery(identity.queryXml) : undefined,
            limit: browse.recordDescriptionQueryLimit,
            preferredLanguage: browse.preferredAlphabetLanguage, signal: request.signal,
            operationClockId: own.recordLifecycle.getClock("description")?.id,
            graphs: selectedGraphs });
          if (request.signal.aborted) return;
          let displayRows = data.rows;
          let displayXml = data.xml;
          own.setLinkedDataImportError("");
          if (own.includeLinkedData && recordTermType === "uri") {
            if (data.dereferencedData?.status !== "complete") {
              own.setLinkedDataImportGraph("");
              own.setLinkedDataImportError(data.dereferencedData?.error || "Linked Data dereferencing did not complete; the graph-server Record remains available.");
              displayRows = data.rows.filter(row => row.sources?.includes("graph-server"));
              displayXml = data.xml.replace(/<fct:row sources="dereferenced-data">[\s\S]*?<\/fct:row>/g, "");
            } else {
              try {
                const disjointTriples = data.dereferencedTripleDelta;
                const graphIri = await persistLinkedDataRecordImport(selectedUri, disjointTriples, request.signal);
                if (request.signal.aborted) return;
                own.setLinkedDataImportGraph(graphIri);
                const categoryMatched = own.selectedRecordCategory && data.rows.some(row =>
                  row.direction === "property" && row.property === "http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
                if (categoryMatched) {
                  const categoryData = await loadRecordDescription({
                    queryXml: identity.queryXml, value: selectedUri, termType: recordTermType,
                    datatype: identity.datatype, lang: identity.lang,
                    typeFilter: own.selectedRecordCategory, includeLinkedData: false, linkedDataGraph: graphIri,
                    facetProjection: own.recordFacetsOnly && recordTermType === "uri" ? recordFacetProjectionFromQuery(identity.queryXml) : undefined,
                    limit: browse.recordDescriptionQueryLimit, preferredLanguage: browse.preferredAlphabetLanguage,
                    signal: request.signal, operationClockId: own.recordLifecycle.getClock("description")?.id,
                    graphs: selectedGraphs,
                  });
                  if (request.signal.aborted) return;
                  if (categoryData.personalGraphError) {
                    own.setLinkedDataImportError(categoryData.personalGraphError);
                  } else {
                    displayRows = categoryData.rows;
                    displayXml = categoryData.xml;
                    data = { ...categoryData, dereferencedData: data.dereferencedData, dereferencedTripleDelta: data.dereferencedTripleDelta, describeTriples: data.describeTriples, dereferencedTriples: data.dereferencedTriples };
                  }
                }
              } catch (error) {
                if (request.signal.aborted) return;
                own.setLinkedDataImportGraph("");
                own.setLinkedDataImportError(error instanceof Error ? error.message : String(error));
                displayRows = data.rows.filter(row => row.sources?.includes("graph-server"));
                displayXml = data.xml.replace(/<fct:row sources="dereferenced-data">[\s\S]*?<\/fct:row>/g, "");
              }
            }
          } else {
            own.setLinkedDataImportGraph("");
          }
          own.setDescribedRecord(displayRows);
          void loadSharedUriLabels({ addr: browse.queryTree.attributes.addr ?? "", uris: [selectedUri, ...displayRows.filter(row => row.termType === "uri").map(row => row.value)], preferredLanguage: browse.preferredAlphabetLanguage, signal: request.signal }).catch(() => {});
          own.setDescribedRecordUri(selectedUri);
          own.setRecordDescriptionSnapshot({ key: currentRecordDescriptionKey, uri: selectedUri,
            xml: displayXml, incomplete: data.incomplete });
          own.setRecordDescribeIncomplete(data.incomplete);
          own.setRecordDebug(current => ({...current, xml: data.debug, compiledSparql: "", sparql: data.query }));
        }
      } catch (error) {
        if (request.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        own.blankNodeContext.fail(currentRecordDescriptionKey);
        const failure = error as Error & { diagnostics?: import("@/lib/bnode/client-record").BlankNodeRecordDiagnostics };
        if (failure.diagnostics) own.setRecordDebug(current => ({ ...current,
          xml: failure.diagnostics!.sourceXml,
          compiledSparql: failure.diagnostics!.compiledSparql,
          sparql: failure.diagnostics!.query,
          diagnostic: JSON.stringify(failure.diagnostics, null, 2),
        }));
        own.setRecordDescriptionError(error instanceof Error ? error.message : String(error));
      } finally {
        if (!request.signal.aborted) own.setIsDescribing(false);
        release();
      }
    })();
    return () => { request.abort(); release(); };
  // This work is keyed exclusively to the Record session, its explicit graph
  // choice, and the passed context; never to an incidental Browse re-render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, selectedUri, recordTermType, identity.bnodeQueryXml,
      identity.datatype, identity.lang, identity.queryXml, own.selectedRecordGraph,
      own.selectedRecordAuthor, own.selectedRecordCategory, selectedGraphScope, browse.recordDescriptionQueryLimit,
      browse.preferredAlphabetLanguage, currentRecordDescriptionKey]);

  // Discovered graphs are independent of DESCRIBE. A graph-discovery timeout
  // must not hide otherwise valid Record properties or Roles.
  useEffect(() => {
    own.setRecordGraphs([]);
    own.setSelectedRecordGraph("");
    own.setSelectedRecordAuthor("");
    own.setRecordGraphError("");
    if (recordTermType === "bnode") {
      const scope = new DOMParser().parseFromString(identity.bnodeQueryXml || "", "application/xml").documentElement.getAttribute("addr")?.split("@", 1)[0] ?? "";
      own.setRecordGraphs(scope && scope !== "$ALL$" ? [scope] : []);
      own.setLoadingRecordGraphs(false);
      return; // No cross-response blank-node graph attribution.
    }
    if (recordTermType === "literal" || !isRecordFocus(selectedUri)) { own.setLoadingRecordGraphs(false); return; }
    const request = new AbortController();
    const release = controller.registerRequest(session.id, request);
    own.setLoadingRecordGraphs(true);
    void (async () => {
      try {
        const projection = recordGraphFctQuery({ addr: browse.queryTree.attributes.addr,
          uri: selectedUri,
          limits: readRecordGraphDiscoveryLimits() });
        const graphs = await loadCompleteRecordGraphList(projection, async (pageXml) => {
          const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST", cache: "no-store", signal: request.signal,
            headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session",  "Content-Type": "application/json", ...(own.recordLifecycle.getClock("graphs") ? {"X-Maestro-Operation-Clock":own.recordLifecycle.getClock("graphs")!.id} : {}), ...proxyDebugHeaders("record-graph-fct", "RecordGraphs") },
            body: JSON.stringify({ queryXml: pageXml }),
          });
          const raw = await response.text();
          const data = response.headers.get("content-type")?.includes("xml") || raw.trimStart().startsWith("<") ? parseFctResponse(raw) : null;
          if (!response.ok || data?.error) throw new Error(data?.error || `Record graph discovery HTTP ${response.status}\n${raw}`);
          return raw;
        }, request.signal);
        if (!request.signal.aborted) own.setRecordGraphs(graphs);
      } catch (error) {
        if (!request.signal.aborted) {
          const message = error instanceof Error ? error.message : String(error);
          // Virtuoso SR186 is an ACL boundary, not a failed Record. Do not
          // retry anonymous GRAPH ?g discovery or surface it as a Record error.
          // Retain a concrete graph already present in the live FCT addr;
          // otherwise leave the selector in its honest All graphs state.
          if (/SR186|OAI\\.DBA\\.ASSISTANT_ID_TO_URI_INVERSE|Named-graph discovery is restricted by Virtuoso/i.test(message)) {
            const explicitGraph = (browse.queryTree.attributes.addr ?? "").split("@", 1)[0].trim();
            own.setRecordGraphs(explicitGraph && explicitGraph !== "$ALL$" ? [explicitGraph] : []);
            own.setRecordGraphError("");
            browserLog.info("record.graph-discovery.restricted", { endpoint: browse.queryTree.attributes.addr ?? "", scope: explicitGraph || "$ALL$" });
          } else own.setRecordGraphError(message);
        }
      } finally {
        if (!request.signal.aborted) own.setLoadingRecordGraphs(false);
        release();
      }
    })();
    return () => { request.abort(); release(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, selectedUri, recordTermType, identity.bnodeQueryXml, browse.queryTree.attributes.addr]);

  useEffect(() => {
    own.setRecordGraphAuthors([]);
    own.setSelectedRecordAuthor("");
    own.setRecordAuthorError("");
    if (recordTermType === "bnode" || !own.selectedRecordGraph || !graphsInSelectedFamily.length) {
      own.setLoadingRecordAuthors(false);
      return;
    }
    const request = new AbortController();
    const release = controller.registerRequest(session.id, request);
    own.setLoadingRecordAuthors(true);
    void readRecordGraphAuthors(browse.queryTree.attributes.addr ?? "", graphsInSelectedFamily, request.signal, own.recordLifecycle.getClock("authors")?.id)
      .then(authors => { if (!request.signal.aborted) {
        own.setRecordGraphAuthors(authors);
        own.setSelectedRecordAuthor(previous => authors.some(author => author.graph === previous) ? previous : "");
      } })
      .catch(error => { if (!request.signal.aborted) own.setRecordAuthorError(String(error)); })
      .finally(() => { if (!request.signal.aborted) own.setLoadingRecordAuthors(false); release(); });
    return () => { request.abort(); release(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, own.selectedRecordGraph, graphsInSelectedFamily.join("\u0000"), browse.queryTree.attributes.addr]);

  useEffect(() => {
    const manual = own.manualRecordFormatSelectionRef.current;
    if (manual && (manual.recordUri !== selectedUri || manual.queryXml !== identity.queryXml)) own.manualRecordFormatSelectionRef.current = null;
  }, [selectedUri, identity.queryXml]);
  // Policy discovery is per pivot, not copied from Browse's selected Record.
  // The formatter is never chosen from a different Record's rdf:type.
  useEffect(() => {
    own.setRecordPolicy(null);
    own.setRecordPolicies([]);
    own.setRecordPolicyCheckedUri("");
    if (!browse.recordFormatPreferenceLoaded || recordTermType === "bnode" || !browse.authSession || own.isDescribing ||
        describedRecordUri !== selectedUri) return;
    // An empty but completed DESCRIBE has no policy candidates. Do not leave
    // the Record formatter stuck on "Looking for a record policy" forever.
    if (!describedRecord.length) { own.setRecordPolicyCheckedUri(selectedUri); return; }
    const recordTypes = [...new Set(describedRecord.filter(r =>
      r.direction === "property" && r.property === "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" &&
      /^[a-z][a-z0-9+.-]*:/i.test(r.value)).map(r => r.value))];
    if (recordTypes.length === 0) { own.setRecordPolicyCheckedUri(selectedUri); return; }
    const request = new AbortController();
    const release = controller.registerRequest(session.id, request);
    own.setIsLoadingRecordPolicy(true);
    void (async () => {
      try {
        const response = await clientRecordPolicyResponse({
          method: "POST", cache: "no-store", signal: request.signal,
          headers: { "Content-Type": "application/json", ...(own.recordLifecycle.getClock("policy") ? {"X-Maestro-Operation-Clock":own.recordLifecycle.getClock("policy")!.id} : {}), ...proxyDebugHeaders("record-policy-discover", "RecordPolicyDiscovery") },
          body: JSON.stringify({ action: "discover", recordTypes, recordUri: selectedUri,
            queryXml: identity.queryXml,
            triples: describedRecord.filter(r => r.direction === "property").map(r => ({
              subject: selectedUri, predicate: r.property, object: r.value, objectType: r.termType,
              ...(r.datatype ? { datatype: r.datatype } : {}),
            })) }),
        });
        const data = await response.json() as { error?: string; debugSparql?: string;
          policies?: Array<{uri:string;label:string;recordShape:string;matchedClasses?:string[];
            templates:Array<{uri:string;label:string}>}> };
        if (!response.ok) throw new Error(data.error || `Policy discovery failed (${response.status}).`);
        if (request.signal.aborted) return;
        const policies: RecordPolicyOption[] = (data.policies ?? []).map(p => ({...p,
          matchedClasses: p.matchedClasses ?? [], template: p.templates[0]?.uri ?? null }));
        own.setRecordDebug(current => ({ ...current, policyDiscovery: data.debugSparql ?? "" }));
        own.setRecordPolicies(policies);
        let preferred = policies.find(p => p.templates.length && recordTypes.some(type => p.matchedClasses.includes(type))) ?? policies.find(p => p.templates.length) ?? null;
        let template = preferred?.templates[0]?.uri ?? "";
        let remembered = false;
        const memoryLease = browse.captureRecordFormatMode();
        if (memoryLease.pinned) {
          try {
            const store = browse.queryTreeHeightDbRef.current?.transaction("preferences", "readonly").objectStore("preferences");
            const read = (kind: "policy" | "template") => new Promise<string | undefined>(resolve => {
              if (!store) { resolve(undefined); return; }
              const request = store.get(`record-${kind}-category:${recordTypes[0]}`);
              request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : undefined);
              request.onerror = () => resolve(undefined);
            });
            const [savedPolicy, savedTemplate] = await Promise.all([read("policy"), read("template")]);
            const saved = policies.find(p => p.uri === savedPolicy && p.templates.some(t => t.uri === savedTemplate));
            if (memoryLease.isCurrent() && (saved || savedTemplate === "")) {
              remembered = true; preferred = saved ?? preferred; template = savedTemplate ?? "";
            }
          } catch { /* No saved choice available. */ }
        }
        if (request.signal.aborted) return;
        const manual = own.manualRecordFormatSelectionRef.current;
        if (manual?.recordUri === selectedUri && manual.queryXml === identity.queryXml) {
          const chosen = policies.find(p => p.uri === manual.policyUri && p.templates.some(t => t.uri === manual.templateUri));
          if (manual.templateUri === "" || chosen) {
            preferred = chosen ?? preferred; template = manual.templateUri; remembered = true;
          }
        }
        if (browse.recordFormatMemoryEnabled() && !remembered) template = "";
        own.setRecordPolicy(preferred);
        own.setSelectedRecordTemplateUri(template);
        setFormatEnabled(Boolean(template));
      } catch (error) {
        if (!request.signal.aborted) own.setRecordPolicyError(error instanceof Error ? error.message : String(error));
      } finally {
        if (!request.signal.aborted) { own.setRecordPolicyCheckedUri(selectedUri); own.setIsLoadingRecordPolicy(false); }
        release();
      }
    })();
    return () => { request.abort(); release(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, selectedUri, identity.queryXml, recordTermType, describedRecord, describedRecordUri, own.isDescribing, browse.authSession, browse.recordFormatPreferenceLoaded]);

  const validationRequestRef = useRef<AbortController | null>(null);
  useEffect(() => () => validationRequestRef.current?.abort(), []);
  async function validateSelectedRecord(policyOverride: RecordPolicyOption | null = recordPolicy) {
    if (!recordDescriptionSnapshot || !policyOverride) return;
    validationRequestRef.current?.abort();
    const request = new AbortController();
    validationRequestRef.current = request;
    const release = controller.registerRequest(session.id, request);
    const snapshot = recordDescriptionSnapshot;
    validation.setIsValidatingRecord(true);
    validation.setRecordValidation(null);
    try {
      const result = await validateRecordSnapshot(policyOverride, snapshot, request.signal, own.recordLifecycle.getClock("validation")?.id);
      if (!request.signal.aborted && requestKeyRef.current === snapshot.key) validation.setRecordValidation(result);
    } catch (error) {
      if (!request.signal.aborted) {
        const message = error instanceof Error ? error.message : String(error);
        own.setRecordPolicyError(message);
        own.recordLifecycle.send({ type: "OP_FAILED", key: snapshot.key, operation: "validation", error: message });
      }
    } finally {
      if (!request.signal.aborted) validation.setIsValidatingRecord(false);
      if (validationRequestRef.current === request) validationRequestRef.current = null;
      release();
    }
  }

  // Same graph-stored template + SaxonJS adapter as Browse; the controller
  // owns the request. Untrusted template markup is sanitized before rendering.
  useEffect(() => {
    own.setFormattedRecordHtml("");
    own.setFormattedRecordButtonsHtml({});
    if (!browse.recordFormatPreferenceLoaded || own.isLoadingRecordPolicy || own.recordPolicyCheckedUri !== selectedUri ||
        own.recordLifecycle.getSnapshot().context.phases.policy === "loading" ||
        !formatEnabled || !recordPolicy || !selectedRecordTemplateUri || !recordDescriptionSnapshot ||
        recordDescriptionSnapshot.key !== currentRecordDescriptionKey ||
        recordTermType === "bnode" || own.isDescribing) return;
    const snapshot = recordDescriptionSnapshot;
    const request = new AbortController();
    const release = controller.registerRequest(session.id, request);
    const formatMode = browse.captureRecordFormatMode();
    const formatRequestKey = `${currentRecordDescriptionKey}|${selectedRecordTemplateUri}`;
    own.recordLifecycle.operation("format", "OP_STARTED", currentRecordDescriptionKey, formatRequestKey);
    void (async () => {
      try {
        const report = await validateRecordSnapshot(recordPolicy, snapshot, request.signal, own.recordLifecycle.getClock("format")?.id);
        if (request.signal.aborted) return;
        validation.setRecordValidation(report);
        if (!report.complete || !report.conforms) throw new Error("Record format requires a complete, conforming SHACL description.");
        const response = await clientRecordPolicyResponse({
          method: "POST", cache: "no-store", signal: request.signal,
          headers: { "Content-Type": "application/json", ...(own.recordLifecycle.getClock("format") ? {"X-Maestro-Operation-Clock":own.recordLifecycle.getClock("format")!.id} : {}), ...proxyDebugHeaders("record-policy-template", "RecordPolicyTemplate") },
          body: JSON.stringify({ action: "template", template: selectedRecordTemplateUri }),
        });
        const data = await response.json() as { templateXslt?: string; error?: string; debugSparql?: string };
        if (!response.ok || !data.templateXslt) throw new Error(data.error || "The Record template could not be loaded.");
        const source = new DOMParser().parseFromString(snapshot.xml, "application/xml");
        if (source.querySelector("parsererror")) throw new Error("Malformed Record FCT XML.");
        const document = await transformMaestroRecordXslt(data.templateXslt, source, identity.queryXml,
          selectedUri, request.signal);
        const root = document.body.firstElementChild;
        if (!root || root.id !== "maestro-record-viewer" || root.tagName.toLowerCase() !== "section") {
          throw new Error("The Record formatter must produce <section id=\"maestro-record-viewer\">.");
        }
        sanitizePivotTemplate(document.body, session.id);
        if (request.signal.aborted) return;
        own.setRecordDebug(current => ({ ...current, templateLookup: data.debugSparql ?? "" }));
        own.setFormattedRecordHtml(document.body.innerHTML);
        if (formatMode.ready && !formatMode.pinned && formatMode.isCurrent()) own.setRecordControlsOpen(false);
        own.setRecordFormatError("");
      } catch (error) {
        if (!request.signal.aborted) own.setRecordFormatError(error instanceof Error ? error.message : String(error));
      } finally { release(); }
    })();
    return () => {
      request.abort();
      own.recordLifecycle.operation("format", "OP_CANCELLED", currentRecordDescriptionKey, formatRequestKey);
      release();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id, formatEnabled, recordPolicy?.uri, selectedRecordTemplateUri,
      recordDescriptionSnapshot, currentRecordDescriptionKey, selectedUri, recordTermType,
      own.isDescribing, own.isLoadingRecordPolicy, own.recordPolicyCheckedUri, browse.recordFormatPreferenceLoaded, identity.queryXml]);

  const describedProperties = useMemo(() => [...describedRecord.reduce((map, row) => {
    const key = `${row.direction}\u0000${row.property}`;
    const group = map.get(key) ?? { property: row.property, direction: row.direction,
      values: [] as RecordValueTerm[] };
    group.values.push(row);
    map.set(key, group);
    return map;
  }, new Map<string, { property: string; direction: RecordValueTerm["direction"]; values: RecordValueTerm[] }>()).values()], [describedRecord]);
  const pageCount = Math.max(1, Math.ceil(describedProperties.length / browse.RECORD_DESCRIPTION_PAGE_SIZE));
  const page = Math.min(own.recordDescriptionPage, pageCount - 1);
  const visible = describedProperties.slice(page * browse.RECORD_DESCRIPTION_PAGE_SIZE, (page + 1) * browse.RECORD_DESCRIPTION_PAGE_SIZE);
  const recordFormatPreferenceKey = (kind: "policy" | "template") => {
    if (!browse.recordFormatMemoryEnabled()) return "";
    const type = describedRecord.find(row => row.direction === "property" &&
      row.property === "http://www.w3.org/1999/02/22-rdf-syntax-ns#type")?.value;
    return type ? `record-${kind}-category:${type}` : "";
  };
  const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const uriValue = recordTermType === "uri" ? `<value datatype="uri">${selectedUri.replace(/&/g,"&amp;").replace(/</g,"&lt;")}</value>` :
    `<value datatype="string">${selectedUri.replace(/&/g,"&amp;").replace(/</g,"&lt;")}</value>`;
  const snapshot = recordDescriptionSnapshot;
  const currentFormattedRecordHtml = snapshot?.key === currentRecordDescriptionKey &&
    !own.isDescribing && formatEnabled ? own.formattedRecordHtml : "";
  const workspace: RecordPaneWorkspace = {
    ...browse,
    activeBlankNodeTab: own.blankNodeResponse?.key === currentRecordDescriptionKey ? own.activeBlankNodeTab : -1,
    blankNodeRecords: own.blankNodeResponse?.key === currentRecordDescriptionKey ? own.blankNodeResponse.records : [],
    recordDescriptionRetrySource: `record:${session.id}`,
    currentFormattedRecordHtml,
    currentRecordDescriptionKey,
    recordDescriptionClock: own.recordLifecycle.getClock("description") ?? undefined,
    recordGraphClock: own.recordLifecycle.getClock("graphs") ?? undefined,
    recordAuthorClock: own.recordLifecycle.getClock("authors") ?? undefined,
    recordPolicyClock: own.recordLifecycle.getClock("policy") ?? undefined,
    recordFormatClock: own.recordLifecycle.getClock("format") ?? undefined,
    recordValidationClock: own.recordLifecycle.getClock("validation") ?? undefined,
    describedProperties,
    describedPropertyCount: describedProperties.filter(r => r.direction === "property").length,
    describedPropertyRows: visible.filter(r => r.direction === "property"),
    describedRecord, describedRecordUri,
    describedRoleCount: describedProperties.filter(r => r.direction === "property-of").length,
    describedRoleRows: visible.filter(r => r.direction === "property-of"),
    displayedRecord: describedRecord, displayedRecordPage: page, displayedRecordPageCount: pageCount,
    downloadRecordDescribe: (format: RecordExportFormat = "ntriples") => downloadRecordDescribeSnapshot(snapshot, currentRecordDescriptionKey, selectedUri, format, recordDownloadTitle(describedRecord, selectedUri)),
    formattedRecordButtonsHtml: own.formattedRecordButtonsHtml,
    formattedRecordContainerRef: own.formattedRecordContainerRef,
    invokeRecordService: async () => { /* Services are never invoked against session 0 from a pivot. */ },
    isDescribing: own.isDescribing,
    isFormattingRecord: own.isFormattingRecord,
    isLoadingRecordPolicy: own.isLoadingRecordPolicy,
    isValidatingRecord: validation.isValidatingRecord,
    loadingRecordAuthors: own.loadingRecordAuthors,
    loadingRecordGraphs: own.loadingRecordGraphs,
    manualRecordFormatSelectionRef: own.manualRecordFormatSelectionRef,
    queryXml: identity.queryXml,
    recordAuthorError: own.recordAuthorError,
    recordAuthors: own.recordAuthors,
    recordControlsOpen: own.recordControlsOpen,
    recordDebug: own.recordDebug,
    recordDescribeIncomplete: own.recordDescribeIncomplete,
    recordDescriptionError: own.recordDescriptionError,
    recordDescriptionSnapshot: snapshot,
    recordFormatEnabled: formatEnabled,
    recordFormatError: own.recordFormatError,
    recordFormatMenuOpen: own.recordFormatMenuOpen,
    recordFormatPreferenceKey,
    recordFormatPreviews: own.recordFormatPreviews,
    recordGraphError: own.recordGraphError,
    recordGraphOptions: own.recordGraphOptions,
    recordGraphs: own.recordGraphs,
    recordPolicies,
    recordPolicy,
    recordPolicyCheckedUri: own.recordPolicyCheckedUri,
    recordPolicyError: own.recordPolicyError,
    recordRootDebugQuery: recordTermType === "bnode" ? (identity.bnodeQueryXml ?? "") :
      `<?xml version="1.0"?><query xmlns="http://openlinksw.com/services/facets/1.0" addr="${escapeXml(browse.queryTree.attributes.addr ?? "")}">${uriValue}<view type="describe" limit="${browse.recordDescriptionQueryLimit}" offset="0"/></query>`,
    recordServiceArguments: own.recordServiceArguments,
    recordServiceDom: own.recordServiceDom,
    recordServiceResults: own.recordServiceResults,
    recordServiceTab: own.recordServiceTab,
    recordServices: own.recordServices,
    recordValidation: validation.recordValidation,
    selectedGroupRecord: undefined,
    selectedRecordAuthor,
    selectedRecordGraph,
    selectedRecordTemplateUri,
    selectedRecordTermType: recordTermType,
    selectedResult: undefined,
    selectedUri,
    setActiveBlankNodeTab: own.setActiveBlankNodeTab,
    chooseBlankNodeSibling: own.chooseBlankNodeSibling,
    setDescribedRecord: own.setDescribedRecord,
    setExplicitBlankNodeAnchor: own.setExplicitBlankNodeAnchor,
    setFormattedRecordButtonsHtml: own.setFormattedRecordButtonsHtml,
    setFormattedRecordHtml: own.setFormattedRecordHtml,
    setRecordControlsOpen: own.setRecordControlsOpen,
    setRecordDescriptionPage: own.setRecordDescriptionPage,
    setRecordDescriptionSnapshot: own.setRecordDescriptionSnapshot,
    setRecordFormatEnabled: setFormatEnabled,
    setRecordFormatError: own.setRecordFormatError,
    setRecordFormatMenuOpen: own.setRecordFormatMenuOpen,
    setRecordPolicy: own.setRecordPolicy,
    setRecordServiceTab: own.setRecordServiceTab,
    setRecordValidation: validation.setRecordValidation,
    setSelectedRecordAuthor: own.setSelectedRecordAuthor,
    setSelectedRecordGraph: own.setSelectedRecordGraph,
    setSelectedRecordTemplateUri: own.setSelectedRecordTemplateUri,
    setSelectedUri: () => { /* Pivot navigation is exclusively an RDFa controller action. */ },
    validateSelectedRecord,
  };
  return workspace;
}

/** Template markup is graph-authored. Allow RDFa, but never active scripts or
 * unsanitized navigation, and namespace HTML IDs across simultaneous panes. */
function sanitizePivotTemplate(root: HTMLElement, sessionId: string): void {
  root.querySelectorAll("script, iframe, object, embed, form, base, link, style, meta[http-equiv], mui\\:template-call")
    .forEach(element => element.remove());
  const ids = new Map<string,string>();
  for (const element of Array.from(root.querySelectorAll("*"))) {
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc" ||
          (["href","src","action","formaction","xlink:href"].includes(name) && /^\s*javascript:/i.test(attr.value))) {
        element.removeAttribute(attr.name);
      }
    }
    if (element.id) {
      const target = `${sessionId}-${element.id}`;
      ids.set(element.id, target);
      element.id = target;
    }
  }
  for (const element of Array.from(root.querySelectorAll("*"))) {
    for (const name of ["for", "aria-controls", "aria-labelledby", "aria-describedby"]) {
      const value = element.getAttribute(name);
      if (value) element.setAttribute(name, value.split(/\s+/).map(id => ids.get(id) ?? id).join(" "));
    }
    const href = element.getAttribute("href");
    if (href?.startsWith("#") && ids.has(href.slice(1))) element.setAttribute("href", `#${ids.get(href.slice(1))}`);
  }
}
