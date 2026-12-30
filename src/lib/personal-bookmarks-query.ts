import { fctQueryTreeApi, serializeFctQuery, type FctQueryNode, type FctQueryTree } from "@/lib/fct-query-api";

const FCT_NS = "http://openlinksw.com/services/facets/1.0";
const BOOKMARK_NS = "http://www.w3.org/2002/01/bookmark#";
const VFCT_NS = "https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#";
const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS_NS = "http://www.w3.org/2000/01/rdf-schema#";
const SKOS_NS = "http://www.w3.org/2004/02/skos/core#";
const DCTERMS_NS = "http://purl.org/dc/terms/";
const DERIVED_NS = "urn:maestro:derived:user-regex:";

function node(id: string, name: string, attributes: Record<string, string> = {}, children: FctQueryNode[] = []): FctQueryNode {
  return { id, name, attributes, children };
}

/** Build the Sheet Bookmarks query exclusively through the public Static Query API. */
export function createPersonalBookmarksQuery(graphIri: string, endpointUrl: string): string {
  if (!graphIri.trim() || !endpointUrl.trim() || graphIri.includes("@") || endpointUrl.includes("@"))
    throw new Error("A valid Personal Bookmarks graph and endpoint are required.");
  const tree: FctQueryTree = fctQueryTreeApi.getTree({
    name: "query",
    attributes: {
      xmlns: FCT_NS,
      "xmlns:bookmark": BOOKMARK_NS,
      inference: "",
      "same-as": "",
      addr: `${graphIri}@${endpointUrl}`,
      id: "a",
      ctr: "bi",
      uctr: "a",
      rctr: "am",
      version: "0.8",
      "xmlns:vfct": VFCT_NS,
      "xmlns:rdf": RDF_NS,
      "xmlns:rdfs": RDFS_NS,
      "xmlns:ns1": DERIVED_NS,
      "xmlns:skos": SKOS_NS,
      "xmlns:dcterms": DCTERMS_NS,
    },
    children: [],
  });

  let next = fctQueryTreeApi.insertNode(tree, null,
    node("am", "class", { iri: "bookmark:Bookmark" }));
  next = fctQueryTreeApi.insertNode(next, null, node("ap", "property", {
    iri: "bookmark:recalls", rid: "a0", isVisible: "false",
  }, [
    node("ar", "property", { iri: "vfct:child", rid: "a2", isOptional: "true" }, [
      node("au", "property", { iri: "rdf:value", rid: "a4" }),
      node("ax", "property", { iri: "vfct:attribute", rid: "a6" }, [
        node("b1", "property", { iri: "rdfs:label", rid: "aa" }),
      ]),
      node("b3", "class", { iri: "vfct:text" }),
    ]),
    node("b5", "property", { iri: "vfct:attribute", rid: "ac", isOptional: "true" }, [
      node("b6", "property", { iri: "rdfs:label", rid: "ad" }),
      node("bb", "property", {
        iri: "ns1:my9lvb0i-1", label: "attribute (parsed)", derive: "regex",
        pattern: "^([^:]+):[\\s\\S]*$", capture: "1", pid: "ad", rid: "ai", isOptional: "true",
      }, [node("bc", "value", { datatype: "string" })]),
      node("b7", "property", { iri: "rdf:value", rid: "ae", isVisible: "false" }),
      node("be", "property", {
        iri: "ns1:my9m05pg-1", label: "domain", derive: "regex",
        pattern: "^.*@https?://([^/:]+).*$", capture: "1", pid: "ae", rid: "aj",
      }),
    ]),
  ]));
  // The derived attribute's literal is authored via setValue, the only API
  // operation that creates FCT <value> bindings.
  next = fctQueryTreeApi.setValue(next, "bb", [{ text: "addr", datatype: "string" }], { replaceExisting: true });
  next = fctQueryTreeApi.insertNode(next, null, node("av", "a", { href: "au" }));
  next = fctQueryTreeApi.insertNode(next, null, node("bf", "a", { href: "be" }));
  next = fctQueryTreeApi.insertNode(next, null, node("bg", "property", { iri: "skos:prefLabel", rid: "ak" }));
  next = fctQueryTreeApi.insertNode(next, null, node("bh", "property", { iri: "dcterms:created", rid: "al" }));
  next = fctQueryTreeApi.insertNode(next, null, node("an", "view", { type: "text", limit: "30", offset: "0" }));
  return serializeFctQuery(next);
}
