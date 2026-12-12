/**
 * Version-aware SPARQL fragment dispatch.
 *
 * Sheet Graph Server metadata is the authority for identity and verified
 * capabilities. Brand/version alone never enables an optional extension.
 * Unknown or incomplete profiles deliberately select portable SPARQL 1.1.
 */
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
  };
};

export type GraphServerBrand = "virtuoso" | "graphdb" | "unknown";
export type TextMatchStrategy = "virtuoso-bif" | "portable-substring";
export type TextExcerptStrategy = "virtuoso-excerpt" | "plain-string";
export type IriRankStrategy = "virtuoso-iri-rank" | "lexical";

export function graphServerBrand(profile?: GraphServerCompilerProfile | null): GraphServerBrand {
  const product = profile?.software.product ?? "";
  if (/virtuoso/i.test(product)) return "virtuoso";
  if (/graphdb|ontotext/i.test(product)) return "graphdb";
  return "unknown";
}

function majorVersion(profile?: GraphServerCompilerProfile | null): number | null {
  const match = /^(?:v)?(\d+)/i.exec(profile?.software.version?.trim() ?? "");
  return match ? Number(match[1]) : null;
}

/** Select text matching only when Sheet metadata positively verifies it. */
export function createTextMatchFactory(profile?: GraphServerCompilerProfile | null): TextMatchStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": {
      switch (majorVersion(profile)) {
        case 7:
        case 8:
        case 9:
          return profile?.capabilities.bifContains ? "virtuoso-bif" : "portable-substring";
        default:
          return profile?.capabilities.bifContains ? "virtuoso-bif" : "portable-substring";
      }
    }
    case "graphdb": {
      // GraphDB's optional full-text integrations are not inferred from brand.
      return "portable-substring";
    }
    default:
      return "portable-substring";
  }
}

export function createTextExcerptFactory(profile?: GraphServerCompilerProfile | null): TextExcerptStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": {
      switch (majorVersion(profile)) {
        case 7:
        case 8:
        case 9:
          return profile?.capabilities.bifVector && profile?.capabilities.bifSearchExcerpt
            ? "virtuoso-excerpt" : "plain-string";
        default:
          return profile?.capabilities.bifVector && profile?.capabilities.bifSearchExcerpt
            ? "virtuoso-excerpt" : "plain-string";
      }
    }
    case "graphdb":
    default:
      return "plain-string";
  }
}

export function createIriRankFactory(profile?: GraphServerCompilerProfile | null): IriRankStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": {
      switch (majorVersion(profile)) {
        case 7:
        case 8:
        case 9:
          return profile?.capabilities.iriRank ? "virtuoso-iri-rank" : "lexical";
        default:
          return profile?.capabilities.iriRank ? "virtuoso-iri-rank" : "lexical";
      }
    }
    case "graphdb":
    default:
      return "lexical";
  }
}

/** Rewrite only Maestro's recognized optional IRI-rank expression. */
export function createIriRankExpressionFactory(
  expression: string,
  profile?: GraphServerCompilerProfile | null,
): string {
  if (createIriRankFactory(profile) === "virtuoso-iri-rank") return expression;
  return expression.replace(
    /<LONG::IRI_RANK>\s*\(\s*(\?[A-Za-z][A-Za-z0-9_]*)\s*\)|\bIRI_RANK\s*\(\s*(\?[A-Za-z][A-Za-z0-9_]*)\s*\)/gi,
    (_match, longTerm: string | undefined, shortTerm: string | undefined) => `STR(${longTerm ?? shortTerm})`,
  );
}

export function createBifNamespaceFactory(profile?: GraphServerCompilerProfile | null): string | null {
  return graphServerBrand(profile) === "virtuoso" &&
    (profile?.capabilities.bifContains || profile?.capabilities.bifVector || profile?.capabilities.bifSearchExcerpt)
    ? "http://www.openlinksw.com/schemas/bif#"
    : null;
}


/** Standard SPARQL 1.1 operations remain the default for these categories.
 * Vendor branches are explicit so future extensions can only be enabled after
 * a version-specific capability probe has been added to Sheet metadata. */
export type PortableFragmentStrategy = "sparql-1.1";

export function createStringFunctionsFactory(profile?: GraphServerCompilerProfile | null): PortableFragmentStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": switch (majorVersion(profile)) { case 7: case 8: case 9: default: return "sparql-1.1"; }
    case "graphdb": switch (majorVersion(profile)) { case 8: case 9: case 10: default: return "sparql-1.1"; }
    default: return "sparql-1.1";
  }
}

export function createRegexFactory(profile?: GraphServerCompilerProfile | null): PortableFragmentStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": switch (majorVersion(profile)) { case 7: case 8: case 9: default: return "sparql-1.1"; }
    case "graphdb": switch (majorVersion(profile)) { case 8: case 9: case 10: default: return "sparql-1.1"; }
    default: return "sparql-1.1";
  }
}

export function createAggregateFactory(profile?: GraphServerCompilerProfile | null): PortableFragmentStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": switch (majorVersion(profile)) { case 7: case 8: case 9: default: return "sparql-1.1"; }
    case "graphdb": switch (majorVersion(profile)) { case 8: case 9: case 10: default: return "sparql-1.1"; }
    default: return "sparql-1.1";
  }
}

export function createGeoFactory(profile?: GraphServerCompilerProfile | null): PortableFragmentStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": switch (majorVersion(profile)) { case 7: case 8: case 9: default: return "sparql-1.1"; }
    case "graphdb": switch (majorVersion(profile)) { case 8: case 9: case 10: default: return "sparql-1.1"; }
    default: return "sparql-1.1";
  }
}

export function createDateTimeFactory(profile?: GraphServerCompilerProfile | null): PortableFragmentStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": switch (majorVersion(profile)) { case 7: case 8: case 9: default: return "sparql-1.1"; }
    case "graphdb": switch (majorVersion(profile)) { case 8: case 9: case 10: default: return "sparql-1.1"; }
    default: return "sparql-1.1";
  }
}

export function createNumericCoercionFactory(profile?: GraphServerCompilerProfile | null): PortableFragmentStrategy {
  switch (graphServerBrand(profile)) {
    case "virtuoso": switch (majorVersion(profile)) { case 7: case 8: case 9: default: return "sparql-1.1"; }
    case "graphdb": switch (majorVersion(profile)) { case 8: case 9: case 10: default: return "sparql-1.1"; }
    default: return "sparql-1.1";
  }
}

export function createSparqlFragmentFactories(profile?: GraphServerCompilerProfile | null) {
  return {
    textMatch: createTextMatchFactory(profile),
    textExcerpt: createTextExcerptFactory(profile),
    iriRank: createIriRankFactory(profile),
    stringFunctions: createStringFunctionsFactory(profile),
    regex: createRegexFactory(profile),
    aggregates: createAggregateFactory(profile),
    geospatial: createGeoFactory(profile),
    dateTime: createDateTimeFactory(profile),
    numericCoercion: createNumericCoercionFactory(profile),
  } as const;
}
