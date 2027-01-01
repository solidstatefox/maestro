import { fctQueryTreeApi, serializeFctQuery, type FctQueryNode, type FctQueryTree } from "@/lib/fct-query-api";
import { ensureFctQueryIds } from "@/lib/fct-node-identity";

const FCT_NS = "http://openlinksw.com/services/facets/1.0";
const VFCT_NS = "https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#";
const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS_NS = "http://www.w3.org/2000/01/rdf-schema#";
const BOOKMARK_NS = "http://www.w3.org/2002/01/bookmark#";
const HISTORY_PROVIDER_NS = "gttp://ggg.maestro.ecosys/shacl/provider/";
const DERIVED_NS = "urn:maestro:derived:user-regex:";

function node(id: string, name: string, attributes: Record<string, string> = {}, children: FctQueryNode[] = []): FctQueryNode {
  return { id, name, attributes, children };
}

/** Build the Sheet History query exclusively through the public Static Query API. */
export function createPersonalHistoryQuery(graphIri: string, endpointUrl: string): string {
  if (!graphIri.trim() || !endpointUrl.trim() || graphIri.includes("@") || endpointUrl.includes("@")) {
    throw new Error("A valid Personal History graph and endpoint are required.");
  }

  let tree: FctQueryTree = fctQueryTreeApi.getTree({
    name: "query",
    attributes: {
      xmlns: FCT_NS,
      "xmlns:vfct": VFCT_NS,
      "xmlns:ns1": HISTORY_PROVIDER_NS,
      "xmlns:bookmark": BOOKMARK_NS,
      "xmlns:rdfs": RDFS_NS,
      "xmlns:rdf": RDF_NS,
      "xmlns:ns2": DERIVED_NS,
      inference: "",
      "same-as": "",
      addr: `${graphIri}@${endpointUrl}`,
      ctr: "c3",
      uctr: "a",
      rctr: "b1",
      version: "0.8",
    },
    children: [],
  });

  tree = fctQueryTreeApi.insertNode(tree, null, node("history-class", "class", { iri: "vfct:QueryHistoryVisit" }));
  tree = fctQueryTreeApi.insertNode(tree, null, node("history-created", "property", {
    iri: "vfct:historyCreated", rid: "am", src: "ns1:history-perspective",
  }));
  tree = fctQueryTreeApi.insertNode(tree, null, node("history-recalls", "property", {
    iri: "bookmark:recalls", rid: "ao", isOptional: "true", isVisible: "false",
  }, [
    node("history-child", "property", { iri: "vfct:child", rid: "aq" }, [
      node("history-label", "property", { iri: "rdfs:label", rid: "as" }),
      node("history-value", "property", { iri: "rdf:value", rid: "au" }),
    ]),
    node("history-attribute", "property", { iri: "vfct:attribute", rid: "aw" }, [
      node("history-attribute-label", "property", { iri: "rdfs:label", rid: "ax" }),
      node("history-label-prefix", "property", {
        iri: "ns2:myd2xrs8-1",
        label: "label prefix",
        derive: "regex",
        pid: "ax",
        rid: "az",
        pattern: "^([^:]+):\\s*@https?://([^/:\\s]+).*$",
        capture: "1",
      }),
      node("history-domain", "property", {
        iri: "ns2:myd2xrs8-2",
        label: "domain",
        derive: "regex",
        pid: "ax",
        rid: "b0",
        pattern: "^([^:]+):\\s*@https?://([^/:\\s]+)",
        capture: "2",
      }),
      node("history-attribute-view", "view", { type: "text", limit: "30", offset: "0" }),
    ]),
  ]));

  // setValue is the supported API for authoring FCT <value> bindings.
  tree = fctQueryTreeApi.setValue(tree, "history-label", [{ text: "text", datatype: "string" }], { replaceExisting: true });
  tree = fctQueryTreeApi.setValue(tree, "history-label-prefix", [{ text: "addr", datatype: "string" }], { replaceExisting: true });
  tree = fctQueryTreeApi.insertNode(tree, null, node("history-view", "view", { type: "text", limit: "30", offset: "0" }));
  const identifiedTree = ensureFctQueryIds(tree);
  const findNodeByUiKey = (nodes: FctQueryNode[], uiKey: string): FctQueryNode | undefined => {
    for (const item of nodes) {
      if (item.uiKey === uiKey) return item;
      const nested = findNodeByUiKey(item.children, uiKey);
      if (nested) return nested;
    }
    return undefined;
  };
  const valueNode = findNodeByUiKey(identifiedTree.children, "history-value");
  const domainNode = findNodeByUiKey(identifiedTree.children, "history-domain");
  if (!valueNode || !domainNode) throw new Error("Could not resolve the History link targets.");
  let linkedTree = fctQueryTreeApi.insertNode(identifiedTree, null, node("history-view-link", "a", { href: valueNode.id }));
  linkedTree = fctQueryTreeApi.insertNode(linkedTree, null, node("history-domain-link", "a", { href: domainNode.id }));

  return serializeFctQuery(linkedTree);
}
