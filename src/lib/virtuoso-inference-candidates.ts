/** Virtuoso inference rule sets Maestro probes explicitly. A failed probe is
 * authoritative negative evidence even when custom user-defined rule sets are allowed. */
export const VIRTUOSO_INFERENCE_RULE_CANDIDATES = [
  "urn:rdfs:subclass:subproperty:inference:rules",
  "urn:owl:equivalent:class:inference:rules",
  "urn:relationships:ontology:inference:rules",
  "urn:class:inf",
  "http://www.w3.org/2002/07/owl#",
  "skos-trans", "facets", "b3s", "b3sifp", "eqinf", "ldp", "oplweb",
  "virtrdf-label", "virtrdf-ifp", "virtrdf-url", "virtrdf-hashtag",
  "virtrdf-meta-entity-class", "virtrdf-eturtle-containers", "virtpivot-rules",
  "urn:det:rdf:label", "cciso", "ActivityStreamsMap", "asEquivalent",
  "rel-me-auth", "urn:analytics:acqof:rule", "urn:com.openlinksw.outarde:inference",
  "http://linkeddata.uriburner.com/dataspace",
  "urn:why-the-triple-is-the-wrong-grain:equivalent-class-rules",
] as const;

const knownInferenceRuleSets: ReadonlySet<string> = new Set(VIRTUOSO_INFERENCE_RULE_CANDIDATES);
export function isKnownVirtuosoInferenceRuleSet(value: string): boolean {
  return knownInferenceRuleSets.has(value);
}
