import type { GraphServerCompilerProfile } from "./sparql-fragment-factories";
import { getActiveSparqlBuilderCatalogue, type SparqlBuilderCatalogue, type SparqlBuilderMethod, type SortToggleDefinition } from "./sparql-builder-catalogue-store";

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
  /** GraphDB's current FCT dialect omits descending ORDER BY clauses. */
  readonly supportsDescendingOrder: boolean;
  /** True only for a version-verified Virtuoso profile with positive IRI_RANK evidence. */
  readonly supportsIriRank: boolean;
  buildTextMatch(text: string): SparqlTextMatchPlan;
  buildTextExcerpt(value: string): SparqlTextExcerptPlan;
  buildResourceRank(variable: string): SparqlResourceRankPlan;
  buildSortExpression(expression: string): string;
  buildTripleOptions(attributes: Readonly<Record<string,string>>): readonly SparqlBuilderDirective[];
  buildPrologue(attributes: Readonly<Record<string,string>>, includeSponger?: boolean): readonly SparqlBuilderDirective[];
  allowsExtensionFunction(qualifiedName: string): boolean;
}

const BIF_NS = "http://www.openlinksw.com/schemas/bif#";
const VIRTUOSO_SAME_AS = new Set(["SAME_AS_OFF","SAME_AS_S","SAME_AS_O","SAME_AS_S_O","SAME_AS","SAME_AS_P"]);
const VIRTUOSO_IFP = new Set(["IFP_OFF","IFP_S","IFP_O","IFP"]);
const SEE_ALSO = ["<http://www.w3.org/2000/01/rdf-schema#seeAlso>","<http://xmlns.com/foaf/0.1/seeAlso>"];
function legacyEnum(value:string,values:ReadonlySet<string>,enabled:string):string {const normalized=value.trim().toUpperCase();return values.has(normalized)?normalized:["YES","TRUE","1","ON"].includes(normalized)?enabled:[...values][0]!;}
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
function capabilityAvailable(profile:GraphServerCompilerProfile|undefined|null,name:string):boolean{
 const caps=profile?.capabilities;if(!caps)return false;
 switch(name){
  case "BifContains":return caps.bifContains;
  case "BifVector":return caps.bifVector;
  case "BifSearchExcerpt":return caps.bifSearchExcerpt;
  case "IriRank":return caps.iriRank;
  case "InferenceRuleSets":return caps.customInferenceRuleSets||caps.inferenceRuleSets.length>0;
  case "SameAsValues":return caps.sameAsValues.length>0;
  default:return false;
 }
}
function catalogueOperation(catalogue:SparqlBuilderCatalogue|null,profile:GraphServerCompilerProfile|undefined|null,brand:string,major:number|null,method:SparqlBuilderMethod):string|null{
 if(!catalogue)return null;
 const dialect=catalogue.dialects.find(d=>d.brand===brand&&d.versionMajor.includes(major??-1))
  ??catalogue.dialects.find(d=>d.id===catalogue.defaultDialect);
 if(!dialect)return null;
 const templates=new Map(catalogue.templates.map(t=>[t.id,t]));
 const candidates=dialect.templates.map(id=>templates.get(id)).filter((t)=>Boolean(t&&t.method===method));
 const selected=candidates.find(t=>t&&t.requiresCapability.every(cap=>capabilityAvailable(profile,cap)));
 if(selected)return selected.operation;
 const fallback=candidates.find(t=>t?.fallback);
 if(fallback?.fallback){const resolved=templates.get(fallback.fallback);if(resolved&&resolved.method===method)return resolved.operation;}
 return candidates.find(t=>t?.isDefault)?.operation??null;
}
function safeVariable(value:string):string {
  if(!/^\?[A-Za-z][A-Za-z0-9_]*$/.test(value))throw new Error("SPARQL builder requires a validated variable.");
  return value;
}

/** Server identity chooses a dialect; verified capability evidence opens
 * individual gates. Every absent, stale or false capability uses SPARQL 1.1. */
export function createBrowseSortToggleDefinitions(
  profile:GraphServerCompilerProfile|null|undefined,
  carrierNodeId:string,
  onSort:(sparql:string,direction:"ASC"|"DESC")=>void,
):SortToggleDefinition[]{
  if(!/^[a-z][a-z0-9]*$/.test(carrierNodeId))return [];
  const builder=createSparqlBuilder(profile);
  if(!builder.supportsIriRank)return [];
  const catalogue=getActiveSparqlBuilderCatalogue();
  if(!catalogue)return [];
  const {brand,major}=identity(profile);
  const selected=catalogue.profiles.find(p=>p.brand===brand&&p.versionMajor.includes(major??-1));
  if(!selected)return [];
  return selected.sortToggles.filter(toggle=>toggle.requiresCapability.every(cap=>capabilityAvailable(profile,cap)))
    .map(toggle=>Object.freeze({...toggle,sparql:toggle.sparql.replace("{nodeId}",carrierNodeId),onSort}));
}

export function createBrowseSortToggleDefinitions(
  profile:GraphServerCompilerProfile|null|undefined,
  carrierNodeId:string,
  onSort:(sparql:string,direction:"ASC"|"DESC")=>void,
):SortToggleDefinition[]{
  if(!/^[a-z][a-z0-9]*$/.test(carrierNodeId))return [];
  const builder=createSparqlBuilder(profile);
  if(!builder.supportsIriRank)return [];
  const catalogue=getActiveSparqlBuilderCatalogue();
  if(!catalogue)return [];
  const {brand,major}=identity(profile);
  const selected=catalogue.profiles.find(p=>p.brand===brand&&p.versionMajor.includes(major??-1));
  if(!selected)return [];
  return selected.sortToggles.filter(toggle=>toggle.requiresCapability.every(cap=>capabilityAvailable(profile,cap)))
    .map(toggle=>Object.freeze({...toggle,sparql:toggle.sparql.replace("{nodeId}",carrierNodeId),onSort}));
}

export function createSparqlBuilder(profile?:GraphServerCompilerProfile|null):SparqlBuilder {
  const {brand,major}=identity(profile);
  const virtuoso=brand==="virtuoso"&&verifiedVirtuoso(profile,major);
  const caps=profile?.capabilities;
  const catalogue=getActiveSparqlBuilderCatalogue();
  const textOperation=catalogueOperation(catalogue,profile,brand,major,"buildTextMatch");
  const excerptOperation=catalogueOperation(catalogue,profile,brand,major,"buildTextExcerpt");
  const rankOperation=catalogueOperation(catalogue,profile,brand,major,"buildResourceRank");
  const tripleOperation=catalogueOperation(catalogue,profile,brand,major,"buildTripleOptions");
  const prologueOperation=catalogueOperation(catalogue,profile,brand,major,"buildPrologue");
  const bifContains=catalogue?textOperation==="VirtuosoBifContains":Boolean(virtuoso&&caps?.bifContains);
  const bifExcerpt=catalogue?excerptOperation==="VirtuosoSearchExcerpt":Boolean(virtuoso&&caps?.bifVector&&caps?.bifSearchExcerpt);
  const iriRank=catalogue?rankOperation==="VirtuosoLongIriRank":Boolean(virtuoso&&caps?.iriRank);
  const allowTripleOptions=catalogue?tripleOperation==="VirtuosoInputOptions":virtuoso;
  const allowVendorDirectives=catalogue?prologueOperation==="VirtuosoDefinePragmas":virtuoso;
  return Object.freeze({
    brand,majorVersion:major,supportsDescendingOrder:brand!=="graphdb",
    supportsIriRank:Boolean(virtuoso&&iriRank),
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
    buildSortExpression(expression:string):string {
      if(iriRank)return expression;
      return expression.replace(/<LONG::IRI_RANK>\s*\(\s*(\?[A-Za-z][A-Za-z0-9_]*)\s*\)|\bIRI_RANK\s*\(\s*(\?[A-Za-z][A-Za-z0-9_]*)\s*\)/gi,(_match,longTerm:string|undefined,shortTerm:string|undefined)=>`STR(${longTerm??shortTerm})`);
    },
    buildTripleOptions(attributes:Readonly<Record<string,string>>):readonly SparqlBuilderDirective[] {
      if(!allowTripleOptions)return [];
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
    buildPrologue(attributes:Readonly<Record<string,string>>,includeSponger=false):readonly SparqlBuilderDirective[] {
      if(!allowVendorDirectives)return [];
      const directives:SparqlBuilderDirective[]=[];
      const inference=(attributes.inference??"").trim();
      if(inference&&inference.toLowerCase()!=="none"&&(caps?.customInferenceRuleSets||caps?.inferenceRuleSets.includes(inference)))
        directives.push({name:"input:inference",value:inference});
      const sameAs=legacyEnum(attributes["same-as"]??"",VIRTUOSO_SAME_AS,"SAME_AS_S_O");
      if(sameAs!=="SAME_AS_OFF"&&caps?.sameAsValues.includes(sameAs))directives.push({name:"input:same-as",value:sameAs});
      const ifp=legacyEnum(attributes.ifp??"IFP_OFF",VIRTUOSO_IFP,"IFP");
      if(ifp!=="IFP_OFF"&&caps?.ifpValues.includes(ifp))directives.push({name:"input:ifp",value:ifp});
      if(includeSponger){
        const spongerOn=(attributes["sponger-on"]??"describe").trim().toLowerCase();
        const sponger=(attributes.sponger??"off").trim().toLowerCase();
        if(caps?.spongerOnModes.includes(spongerOn)&&caps.spongerModes.includes(sponger)){
          if(sponger==="soft"||sponger==="replace")directives.push({name:"get:soft",value:sponger});
          else if(["grab-all","grab-seealso","grab-everything"].includes(sponger)){
            directives.push({name:"input:grab-all",value:"yes"});
            if(sponger==="grab-everything")directives.push({name:"input:grab-intermediate",value:"yes"});
            directives.push({name:"input:grab-depth",value:"5",raw:true});
            directives.push({name:"input:grab-limit",value:sponger==="grab-everything"?"500":sponger==="grab-seealso"?"200":"100",raw:true});
            if(sponger!=="grab-all")for(const iri of SEE_ALSO)directives.push({name:"input:grab-seealso",value:iri,raw:true});
          }
        }
      }
      return Object.freeze(directives);
    },
    allowsExtensionFunction(qualifiedName:string):boolean {
      const name=qualifiedName.toLowerCase();
      return name.startsWith("bif:")&&virtuoso&&BIF_SCALAR_FUNCTIONS.has(name.slice(4));
    },
  });
}

export const SPARQL_BUILDER_BIF_NAMESPACE = BIF_NS;
