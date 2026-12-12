import { graphServerBrand, type GraphServerCompilerProfile } from "./sparql-fragment-factories";

export type VirtuosoPragma = { name: string; value: string; raw?: boolean };

/** No inference ruleset is assumed: rule-set availability is endpoint-specific. */
export const DEFAULT_VIRTUOSO_INFERENCE = "";
export const VIRTUOSO_SAME_AS_VALUES = ["SAME_AS_OFF", "SAME_AS_S", "SAME_AS_O", "SAME_AS_S_O", "SAME_AS", "SAME_AS_P"] as const;
export const VIRTUOSO_IFP_VALUES = ["IFP_OFF", "IFP_S", "IFP_O", "IFP"] as const;

const SEE_ALSO = [
  "<http://www.w3.org/2000/01/rdf-schema#seeAlso>",
  "<http://xmlns.com/foaf/0.1/seeAlso>",
];

function legacyEnum(value: string, values: readonly string[], enabled: string): string {
  const normalized = value.trim().toUpperCase();
  if (values.includes(normalized)) return normalized;
  if (["YES", "TRUE", "1", "ON"].includes(normalized)) return enabled;
  return values[0];
}

/** Shared Virtuoso pragma policy for Results, derived queries, facets and counts. */
export function buildVirtuosoPragmas(
  attributes: Readonly<Record<string, string>>,
  includeSponger: boolean,
  profile?: GraphServerCompilerProfile,
): VirtuosoPragma[] {
  // DEFINE input:* and get:* are Virtuoso syntax. Unknown/GraphDB profiles
  // deliberately emit no vendor pragmas and retain SPARQL 1.1 behavior.
  if (!profile || graphServerBrand(profile) !== "virtuoso") return [];
  const capabilities = profile.capabilities;
  const pragmas: VirtuosoPragma[] = [];
  const inference = (attributes.inference ?? "").trim();
  if (inference && inference.toLowerCase() !== "none" &&
      (capabilities.customInferenceRuleSets || capabilities.inferenceRuleSets.includes(inference)))
    pragmas.push({ name: "input:inference", value: inference });

  // OFF is the protocol default and needs no Virtuoso-only DEFINE. Omitting
  // disabled pragmas keeps ordinary FCT reads portable to non-Virtuoso
  // SPARQL endpoints (which reject DEFINE input:* directives altogether).
  const sameAs = legacyEnum(attributes["same-as"] ?? "", VIRTUOSO_SAME_AS_VALUES, "SAME_AS_S_O");
  if (sameAs !== "SAME_AS_OFF" && capabilities.sameAsValues.includes(sameAs)) pragmas.push({ name: "input:same-as", value: sameAs });

  const ifp = legacyEnum(attributes.ifp ?? "IFP_OFF", VIRTUOSO_IFP_VALUES, "IFP");
  if (ifp !== "IFP_OFF" && capabilities.ifpValues.includes(ifp)) pragmas.push({ name: "input:ifp", value: ifp });

  if (!includeSponger) return pragmas;
  const spongerOn = (attributes["sponger-on"] ?? "describe").trim().toLowerCase();
  if (!capabilities.spongerOnModes.includes(spongerOn)) return pragmas;
  const sponger = (attributes.sponger ?? "off").trim().toLowerCase();
  if (!capabilities.spongerModes.includes(sponger)) return pragmas;
  if (sponger === "soft" || sponger === "replace") {
    pragmas.push({ name: "get:soft", value: sponger });
  } else if (sponger === "grab-all" || sponger === "grab-seealso" || sponger === "grab-everything") {
    pragmas.push({ name: "input:grab-all", value: "yes" });
    if (sponger === "grab-everything") pragmas.push({ name: "input:grab-intermediate", value: "yes" });
    pragmas.push({ name: "input:grab-depth", value: "5", raw: true });
    pragmas.push({ name: "input:grab-limit", value: sponger === "grab-everything" ? "500" : sponger === "grab-seealso" ? "200" : "100", raw: true });
    if (sponger !== "grab-all")
      for (const iri of SEE_ALSO) pragmas.push({ name: "input:grab-seealso", value: iri, raw: true });
  }
  return pragmas;
}
