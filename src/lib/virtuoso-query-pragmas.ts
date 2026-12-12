import { createSparqlBuilder, type SparqlBuilderDirective } from "./sparql-builder";
import type { GraphServerCompilerProfile } from "./sparql-fragment-factories";

export type VirtuosoPragma = SparqlBuilderDirective;
export const DEFAULT_VIRTUOSO_INFERENCE = "";
export const VIRTUOSO_SAME_AS_VALUES = ["SAME_AS_OFF", "SAME_AS_S", "SAME_AS_O", "SAME_AS_S_O", "SAME_AS", "SAME_AS_P"] as const;
export const VIRTUOSO_IFP_VALUES = ["IFP_OFF", "IFP_S", "IFP_O", "IFP"] as const;

/** Compatibility adapter. Vendor directive policy is owned by SparqlBuilder. */
export function buildVirtuosoPragmas(attributes: Readonly<Record<string,string>>, includeSponger: boolean, profile?: GraphServerCompilerProfile): VirtuosoPragma[] {
  return [...createSparqlBuilder(profile).buildPrologue(attributes,includeSponger)];
}
