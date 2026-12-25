/**
 * Compatibility selectors backed by the typed SPARQL builder.
 * New compiler code should use createSparqlBuilder() directly.
 */
import { createSparqlBuilder } from "./sparql-builder";

export type GraphServerCompilerProfile = {
  endpoint: string;
  software: { product: string; version: string | null };
  capabilities: {
    iriRank: boolean;
    bifContains: boolean;
    bifVector: boolean;
    bifSearchExcerpt: boolean;
    inferenceRuleSets: string[];
    sameAsValues: string[];
    ifpValues: string[];
    spongerModes: string[];
    spongerOnModes: string[];
    customInferenceRuleSets: boolean;
    wikibaseLabelService?: boolean;
  };
};
export type GraphServerBrand = "virtuoso" | "graphdb" | "unknown";
export type TextMatchStrategy = "virtuoso-bif" | "portable-substring";
export type TextExcerptStrategy = "virtuoso-excerpt" | "plain-string";
export type IriRankStrategy = "virtuoso-iri-rank" | "lexical";

export function graphServerBrand(profile?:GraphServerCompilerProfile|null):GraphServerBrand {
  return createSparqlBuilder(profile).brand;
}
export function createTextMatchFactory(profile?:GraphServerCompilerProfile|null):TextMatchStrategy {
  return createSparqlBuilder(profile).buildTextSearch("builder probe","?value").kind==="virtuoso"?"virtuoso-bif":"portable-substring";
}
export function createTextExcerptFactory(profile?:GraphServerCompilerProfile|null):TextExcerptStrategy {
  return createSparqlBuilder(profile).buildTextExcerpt("?value",[]).kind==="virtuoso-search-excerpt"?"virtuoso-excerpt":"plain-string";
}
export function createIriRankFactory(profile?:GraphServerCompilerProfile|null):IriRankStrategy {
  return createSparqlBuilder(profile).buildResourceRank("?value").kind==="virtuoso-long-iri-rank"?"virtuoso-iri-rank":"lexical";
}
/** Legacy string adapter retained for the FCT sort-expression boundary. */
export function createIriRankExpressionFactory(expression:string,profile?:GraphServerCompilerProfile|null):string {
  if(createIriRankFactory(profile)==="virtuoso-iri-rank")return expression;
  return expression.replace(/<LONG::IRI_RANK>\s*\(\s*(\?[A-Za-z][A-Za-z0-9_]*)\s*\)|\bIRI_RANK\s*\(\s*(\?[A-Za-z][A-Za-z0-9_]*)\s*\)/gi,
    (_match,longTerm:string|undefined,shortTerm:string|undefined)=>`STR(${longTerm??shortTerm})`);
}
export function createBifNamespaceFactory(profile?:GraphServerCompilerProfile|null):string|null {
  const builder=createSparqlBuilder(profile);
  return builder.buildTextSearch("builder probe","?value").kind==="virtuoso"||
    builder.buildTextExcerpt("?value",[]).kind==="virtuoso-search-excerpt"||
    builder.buildResourceRank("?value").kind==="virtuoso-long-iri-rank"
    ? "http://www.openlinksw.com/schemas/bif#" : null;
}
export type PortableFragmentStrategy="sparql-1.1";
const portable=(_profile?:GraphServerCompilerProfile|null):PortableFragmentStrategy=>"sparql-1.1";
export const createStringFunctionsFactory=portable;
export const createRegexFactory=portable;
export const createAggregateFactory=portable;
export const createGeoFactory=portable;
export const createDateTimeFactory=portable;
export const createNumericCoercionFactory=portable;
export function createSparqlFragmentFactories(profile?:GraphServerCompilerProfile|null){
 return {textMatch:createTextMatchFactory(profile),textExcerpt:createTextExcerptFactory(profile),iriRank:createIriRankFactory(profile),
 stringFunctions:createStringFunctionsFactory(profile),regex:createRegexFactory(profile),aggregates:createAggregateFactory(profile),
 geospatial:createGeoFactory(profile),dateTime:createDateTimeFactory(profile),numericCoercion:createNumericCoercionFactory(profile)} as const;
}
