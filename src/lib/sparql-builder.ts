import type { GraphServerCompilerProfile } from "./sparql-fragment-factories";

/** Typed, deliberately narrow fragments accepted from the SPARQL compiler.
 * These are plans for AST construction, never raw SPARQL source strings. */
export type SparqlTextMatchPlan =
  | { kind: "portable-substring"; tokens: readonly string[] }
  | { kind: "virtuoso-bif-contains"; searchText: string };
export type SparqlTextExcerptPlan =
  | { kind: "plain-string"; value: string }
  | { kind: "virtuoso-search-excerpt"; value: string };
export type SparqlResourceRankPlan =
  | { kind: "lexical-string"; variable: string }
  | { kind: "virtuoso-long-iri-rank"; variable: string };
export type SparqlBuilderDirective = Readonly<{name:string;value:string;raw?:boolean}>;

export interface SparqlBuilder {
  readonly brand: "virtuoso" | "graphdb" | "unknown";
  readonly majorVersion: number | null;
  buildTextMatch(text: string): SparqlTextMatchPlan;
  buildTextExcerpt(value: string): SparqlTextExcerptPlan;
  buildResourceRank(variable: string): SparqlResourceRankPlan;
  buildTripleOptions(attributes: Readonly<Record<string,string>>): readonly SparqlBuilderDirective[];
  buildPrologue(attributes: Readonly<Record<string,string>>, includeSponger?: boolean): Readonly<{vendorDirectivesAllowed:boolean}>;
  allowsExtensionFunction(qualifiedName: string): boolean;
}

const BIF_NS = "http://www.openlinksw.com/schemas/bif#";
const VIRTUOSO_SAME_AS = new Set(["SAME_AS_OFF","SAME_AS_S","SAME_AS_O","SAME_AS_S_O","SAME_AS","SAME_AS_P"]);
const VIRTUOSO_IFP = new Set(["IFP_OFF","IFP_S","IFP_O","IFP"]);
const BIF_SCALAR_FUNCTIONS = new Set([
  "log","log10","exp","power","sqrt","sin","cos","tan","floor","ceiling","round",
  "asin","acos","atan","sinh","cosh","tanh","mod","pi","encode_b32_num","decode_b32_num",
  "base36dec","base36enc","bin2hex","hex2bin","aref","sprintf_inverse","sprintf",
]);
function identity(profile?:GraphServerCompilerProfile|null):{brand:SparqlBuilder["brand"];major:number|null}{
  const product=profile?.software.product??"";
  const brand=/virtuoso/i.test(product)?"virtuoso":/graphdb|ontotext/i.test(product)?"graphdb":"unknown";
  const version=/^(?:v)?(\d+)/i.exec(profile?.software.version?.trim()??"");
  return {brand,major:version?Number(version[1]):null};
}
function verifiedVirtuoso(profile:GraphServerCompilerProfile|undefined|null,major:number|null):boolean {
  return Boolean(profile && /virtuoso/i.test(profile.software.product) && [7,8,9].includes(major??-1));
}
function safeVariable(value:string):string {
  if(!/^\?[A-Za-z][A-Za-z0-9_]*$/.test(value))throw new Error("SPARQL builder requires a validated variable.");
  return value;
}
function normalizeEnum(value:string,allowed:ReadonlySet<string>,enabled:string):string{
  const v=value.trim().toUpperCase();
  if(allowed.has(v))return v;
  if(["YES","TRUE","1","ON"].includes(v))return enabled;
  return [...allowed][0]!;
}

/** Server identity chooses a dialect; verified capability evidence opens
 * individual gates. Every absent, stale or false capability uses SPARQL 1.1. */
export function createSparqlBuilder(profile?:GraphServerCompilerProfile|null):SparqlBuilder {
  const {brand,major}=identity(profile);
  const virtuoso=brand==="virtuoso"&&verifiedVirtuoso(profile,major);
  const caps=profile?.capabilities;
  const bifContains=Boolean(virtuoso&&caps?.bifContains);
  const bifExcerpt=Boolean(virtuoso&&caps?.bifVector&&caps?.bifSearchExcerpt);
  const iriRank=Boolean(virtuoso&&caps?.iriRank);
  const hasInference=Boolean(virtuoso&&(caps?.customInferenceRuleSets||caps?.inferenceRuleSets.length));
  const hasSameAs=Boolean(virtuoso&&caps?.sameAsValues.length);
  return Object.freeze({
    brand,majorVersion:major,
    buildTextMatch(text:string):SparqlTextMatchPlan {
      const tokens=text.match(/[\p{L}\p{N}_]+/gu)??[];
      return bifContains?{kind:"virtuoso-bif-contains",searchText:text}:{kind:"portable-substring",tokens};
    },
    buildTextExcerpt(value:string):SparqlTextExcerptPlan {
      return bifExcerpt?{kind:"virtuoso-search-excerpt",value}:{kind:"plain-string",value};
    },
    buildResourceRank(variable:string):SparqlResourceRankPlan {
      const term=safeVariable(variable);
      return iriRank?{kind:"virtuoso-long-iri-rank",variable:term}:{kind:"lexical-string",variable:term};
    },
    buildTripleOptions(attributes:Readonly<Record<string,string>>):readonly SparqlBuilderDirective[] {
      if(!virtuoso)return [];
      const directives:SparqlBuilderDirective[]=[];
      const inference=(attributes.inference??"").trim();
      if(inference&&inference.toLowerCase()!=="none"&&(caps?.customInferenceRuleSets||caps?.inferenceRuleSets.includes(inference)))
        directives.push({name:"input:inference",value:inference});
      const raw=(attributes.same_as??"").trim();
      if(raw){
        const sameAs=["yes","true","1"].includes(raw.toLowerCase())?"SAME_AS_S_O":raw.toUpperCase();
        if(VIRTUOSO_SAME_AS.has(sameAs)&&sameAs!=="SAME_AS_OFF"&&caps?.sameAsValues.includes(sameAs))
          directives.push({name:"input:same-as",value:sameAs});
      }
      return directives;
    },
    buildPrologue(_attributes:Readonly<Record<string,string>>,_includeSponger=false){
      return Object.freeze({vendorDirectivesAllowed:virtuoso&&(hasInference||hasSameAs||Boolean(caps?.ifpValues.length)||Boolean(caps?.spongerModes.length))});
    },
    allowsExtensionFunction(qualifiedName:string):boolean {
      const name=qualifiedName.toLowerCase();
      return name.startsWith("bif:")&&virtuoso&&BIF_SCALAR_FUNCTIONS.has(name.slice(4));
    },
  });
}

export const SPARQL_BUILDER_BIF_NAMESPACE = BIF_NS;
