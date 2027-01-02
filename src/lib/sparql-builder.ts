// Call-time use only: the translator also imports this module.
import { serializeStandalonePatterns, type SparqlPattern } from "./fct-sparql-translator";
import type { GraphServerCompilerProfile } from "./sparql-fragment-factories";
import { getActiveSparqlBuilderCatalogue, type SparqlBuilderCatalogue, type SparqlBuilderMethod, type SparqlBuilderSortMetadata } from "./sparql-builder-catalogue-store";
import { isKnownVirtuosoInferenceRuleSet } from "./virtuoso-inference-candidates";

/** Typed, deliberately narrow fragments accepted from the SPARQL compiler.
 * These are plans for AST construction, never raw SPARQL source strings. */
export type SparqlTextExcerptPlan =
  | { kind:"plain-string"; value:string }
  | { kind:"virtuoso-search-excerpt"; value:string; functionName:"bif:search_excerpt"; vectorFunctionName:"bif:vector" };
export type SparqlTextSearchPlan =
  | { kind: "portable"; tokens: readonly string[]; excerpt: SparqlTextExcerptPlan }
  | { kind: "virtuoso"; searchText: string; tokens: readonly string[]; excerpt: SparqlTextExcerptPlan };
export type SparqlResourceRankPlan =
  | { kind: "lexical-string"; variable: string }
  | { kind: "virtuoso-long-iri-rank"; variable: string };
export type SparqlBuilderDirective = Readonly<{name:string;value:string;raw?:boolean}>;
export type SparqlBuilderOrderInput = Readonly<{expression:string;direction:"ASC"|"DESC";resourceRank?:boolean}>;
export type SparqlBuilderOrder = Readonly<{expression:string;direction:"ASC"|"DESC"}>;
export type SparqlTextPatternPlan =
  | Readonly<{kind:"virtuoso-full-text";value:string;searchText:string}>
  | Readonly<{kind:"portable-contains";value:string;searchText:string}>;

export type SparqlQueryPrefix = Readonly<{prefix:string;iri:string}>;
export type SparqlQueryPlan = Readonly<{
  kind:"select"|"ask"|"describe"|"update";
  describe?:string;
  from?:readonly string[];
  /** Typed patterns are preferred. Strings remain only for callers not yet migrated;
   * tests/maestro-sparql-raw-ratchet.test.ts keeps their number from growing. */
  where:readonly (string|SparqlPattern)[];
  projections?:readonly string[];
  distinct?:boolean;
  groupBy?:readonly string[];
  having?:string;
  extensions?:readonly string[];
  orderBy?:readonly string[];
  limit?:number;
  offset?:number;
  delete?:string;
  insert?:string;
  deleteData?:string;
  insertData?:string;
  clearGraph?:string;
  clearSilent?:boolean;
  dropGraph?:string;
  dropSilent?:boolean;
  directives?:readonly SparqlBuilderDirective[];
  prefixes?:readonly SparqlQueryPrefix[];
  /** Validated PREFIX/DEFINE lines retained from the authoritative FCT compiler. */
  prologue?:readonly string[];
}>;

export interface SparqlBuilder {
  readonly brand: "virtuoso" | "graphdb" | "unknown";
  readonly majorVersion: number | null;
  /** GraphDB's current FCT dialect omits descending ORDER BY clauses. */
  readonly supportsDescendingOrder: boolean;
  /** True only for a version-verified Virtuoso profile with positive IRI_RANK evidence. */
  readonly supportsIriRank: boolean;
  /** Compose a complete query document from compiler-produced clauses. */
  buildQuery(plan:SparqlQueryPlan):string;
  buildTextSearch(text: string, value: string): SparqlTextSearchPlan;
  /** Serialize a typed full-text operation selected by this server profile. */
  buildTextSearchPattern(plan:SparqlTextPatternPlan):string;
  buildTextExcerpt(value:string,tokens:readonly string[]):SparqlTextExcerptPlan;
  buildResourceRank(variable: string): SparqlResourceRankPlan;
  buildSortMetadata(): readonly SparqlBuilderSortMetadata[];
  buildOrderByClause(orders: readonly SparqlBuilderOrderInput[]): readonly SparqlBuilderOrder[];
  buildSortExpression(expression: string): string;
  buildTripleOptions(attributes: Readonly<Record<string,string>>): readonly SparqlBuilderDirective[];
  buildPrologue(attributes: Readonly<Record<string,string>>, includeSponger?: boolean): readonly SparqlBuilderDirective[];
  /** Return only the WHERE-pattern fragment used to resolve URI labels. */
  buildUriLabelPattern(input: { predicates: readonly string[]; preferredLanguage: string }): string;
  buildLanguageFilter(language:string,options:{includeIri:boolean;includeBlankNode:boolean;includeLanguageNeutralLiteral:boolean}): {kind:"if"|"coalesce";language:string;options?:{includeIri:boolean;includeBlankNode:boolean;includeLanguageNeutralLiteral:boolean}};
  allowsExtensionFunction(qualifiedName: string): boolean;
}

const BIF_NS = "http://www.openlinksw.com/schemas/bif#";
export enum VirtuosoSameAs {
  Off = "SAME_AS_OFF",
  Subjects = "SAME_AS_S",
  Objects = "SAME_AS_O",
  SubjectsAndObjects = "SAME_AS_S_O",
  SubjectsObjectsAndPredicates = "SAME_AS",
  Predicates = "SAME_AS_P",
}
const VIRTUOSO_SAME_AS: ReadonlySet<string> = new Set(Object.values(VirtuosoSameAs));
export function isVirtuosoSameAs(value: string | undefined): value is VirtuosoSameAs {
  return value !== undefined && VIRTUOSO_SAME_AS.has(value);
}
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
  case "WikibaseLabelService":return caps.wikibaseLabelService===true;
  default:return false;
 }
}
function catalogueOperation(catalogue:SparqlBuilderCatalogue|null,serverProfile:GraphServerCompilerProfile|undefined|null,brand:string,major:number|null,method:SparqlBuilderMethod):string|null{
 if(!catalogue)return null;
 const brandProfile=catalogue.profiles.find(p=>p.brand===brand);
 const brandProfileMatches=Boolean(brandProfile&&(
  major!==null
   ? brandProfile.versionMajor.includes(major)
   : brandProfile.templates.some(id=>{
      const template=catalogue.templates.find(candidate=>candidate.id===id);
      return Boolean(template&&template.method===method&&!template.isDefault&&template.requiresCapability.length>0&&
       template.requiresCapability.every(cap=>capabilityAvailable(serverProfile,cap)));
     })
 ));
 const selectedProfile=(brandProfileMatches?brandProfile:undefined)
  ??catalogue.profiles.find(p=>p.id===catalogue.defaultProfile);
 if(!selectedProfile)return null;
 const templates=new Map(catalogue.templates.map(t=>[t.id,t]));
 const candidates=selectedProfile.templates.map(id=>templates.get(id)).filter((t)=>Boolean(t&&t.method===method));
 const applicable=[...candidates].filter((t): t is NonNullable<typeof t>=>Boolean(t&&!t.isDefault&&t.requiresCapability.every(cap=>capabilityAvailable(serverProfile,cap))))
  .sort((a,b)=>b.requiresCapability.length-a.requiresCapability.length)[0];
 if(applicable)return applicable.operation;
 const unavailable=candidates.find(t=>Boolean(t&&!t.isDefault&&t.requiresCapability.length&&
  !t.requiresCapability.every(cap=>capabilityAvailable(serverProfile,cap))&&t.fallback));
 if(unavailable?.fallback){
  const fallback=templates.get(unavailable.fallback);
  if(fallback&&fallback.method===method)return fallback.operation;
 }
 return candidates.find(t=>t?.isDefault)?.operation??null;
}
function safeVariable(value:string):string {
  if(!/^\?[A-Za-z][A-Za-z0-9_]*$/.test(value))throw new Error("SPARQL builder requires a validated variable.");
  return value;
}

function serializeQueryPlan(plan:SparqlQueryPlan, options:{supportsDescendingOrder:boolean;supportsIriRank:boolean}):string {
  // Adjacent patterns are serialized together so their filters stay in one scope.
  const where:string[]=[];
  let typed:SparqlPattern[]=[];
  const flush=()=>{if(typed.length){where.push(serializeStandalonePatterns(typed));typed=[];}};
  for(const item of plan.where){
    if(typeof item==="string"){flush();where.push(item);}else typed.push(item);
  }
  flush();
  if(plan.kind==="select"&&(!plan.projections?.length||plan.projections.some(value=>!value.trim())))
    throw new Error("SPARQL SELECT requires at least one projection.");
  if((plan.kind==="ask"||plan.kind==="describe")&&(plan.projections?.length||plan.groupBy?.length||plan.having||plan.extensions?.length||plan.orderBy?.length||plan.limit!==undefined||plan.offset!==undefined))
    throw new Error(`SPARQL ${plan.kind.toUpperCase()} does not accept SELECT modifiers.`);
  if(plan.kind==="describe"&&(!plan.describe?.trim()||/[\r\n]/.test(plan.describe)))
    throw new Error("SPARQL DESCRIBE requires one target term.");
  if(plan.kind==="update"){
    const dataCount=Number(Boolean(plan.deleteData))+Number(Boolean(plan.insertData));
    const standard=Boolean(plan.delete||plan.insert), clear=Boolean(plan.clearGraph), drop=Boolean(plan.dropGraph);
    if(plan.projections?.length||plan.groupBy?.length||plan.having||plan.extensions?.length||plan.orderBy?.length||plan.from?.length||plan.limit!==undefined||plan.offset!==undefined||
      Number(standard)+Number(dataCount>0)+Number(clear)+Number(drop)!==1||dataCount>1||(plan.clearSilent&&!clear)||(plan.dropSilent&&!drop)||
      (dataCount>0&&(plan.where.length||standard||clear||drop))||(clear&&(plan.where.length||standard||dataCount||drop))||(drop&&(plan.where.length||standard||dataCount||clear))||
      (standard&&!plan.where.length))
      throw new Error("SPARQL UPDATE requires one valid DELETE/INSERT WHERE, DATA, or CLEAR operation.");
    if(clear&&!/^<[^<>\s]+>$/.test(plan.clearGraph!))throw new Error("SPARQL CLEAR requires a validated graph IRI.");
    if(drop&&!/^<[^<>\s]+>$/.test(plan.dropGraph!))throw new Error("SPARQL DROP requires a validated graph IRI.");
  }
  for(const value of [plan.limit,plan.offset]) if(value!==undefined&&(!Number.isSafeInteger(value)||value<0))
    throw new Error("SPARQL pagination values must be non-negative safe integers.");
  const directives=(plan.directives??[]).map(({name,value,raw})=>{
    if(!/^[A-Za-z][A-Za-z0-9:_-]*$/.test(name))throw new Error("Invalid SPARQL directive name.");
    const escaped=value.replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\r/g,"\\r").replace(/\n/g,"\\n").replace(/\t/g,"\\t");
    return "DEFINE "+name+" "+(raw?value:'"'+escaped+'"');
  });
  const prefixes=(plan.prefixes??[]).map(({prefix,iri})=>{
    if(!/^[A-Za-z][A-Za-z0-9_-]*$/.test(prefix)||!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(iri)||/[<>\s]/.test(iri))
      throw new Error("Invalid SPARQL prefix declaration.");
    return "PREFIX "+prefix+": <"+iri+">";
  });
  const prologue=(plan.prologue??[]).map(line=>{
    const value=line.trim();
    const prefixLine=/^PREFIX\s+[A-Za-z][A-Za-z0-9_-]*:\s*<[A-Za-z][A-Za-z0-9+.-]*:[^<>\s]+>$/i.test(value);
    const baseLine=/^BASE\s+<[^<>\s]+>$/i.test(value);
    const defineLine=/^DEFINE\s+[A-Za-z][A-Za-z0-9:_-]*\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|<[^<>\s]+>|[A-Za-z0-9_:.+-]+)$/i.test(value);
    if(!value||/[\r\n]/.test(value)||(!prefixLine&&!defineLine&&!baseLine))
      throw new Error("Invalid SPARQL compiler prologue line.");
    return value;
  });
  const dataset=(plan.from??[]).map(value=>{if(!/^<[^<>\s]+>$/.test(value))throw new Error("SPARQL FROM requires a validated graph IRI.");return "FROM "+value;});
  const lines=[...prologue,...directives,...prefixes];
  if(plan.kind==="update"){
    if(plan.clearGraph)lines.push("CLEAR "+(plan.clearSilent?"SILENT ":"")+"GRAPH "+plan.clearGraph);
    else if(plan.dropGraph)lines.push("DROP "+(plan.dropSilent?"SILENT ":"")+"GRAPH "+plan.dropGraph);
    else if(plan.deleteData)lines.push("DELETE DATA {\n  "+plan.deleteData+"\n}");
    else if(plan.insertData)lines.push("INSERT DATA {\n  "+plan.insertData+"\n}");
    else {
      if(plan.delete)lines.push("DELETE {\n  "+plan.delete+"\n}");
      if(plan.insert)lines.push("INSERT {\n  "+plan.insert+"\n}");
      lines.push("WHERE {\n  "+where.join("\n  ")+"\n}");
    }
  }else{
    const head=plan.kind==="ask"?"ASK":plan.kind==="describe"?"DESCRIBE "+plan.describe:"SELECT "+(plan.distinct?"DISTINCT ":"")+plan.projections!.join(" ");
    const filters:string[]=[];
    const optionsExtensions:string[]=[];
    for(const extension of plan.extensions??[]){
      const value=extension.trim();
      if(/^FILTER\s*\([\s\S]*\)$/i.test(value))filters.push(value);
      else if(/^OPTION\s*\([\s\S]*\)$/i.test(value))optionsExtensions.push(value);
      else throw new Error("Unsupported SPARQL query extension.");
    }
    lines.push(head,...dataset);
    lines.push("WHERE {\n  "+[...where,...filters].join("\n  ")+"\n}");
    lines.push(...optionsExtensions);
    if(plan.groupBy?.length)lines.push("GROUP BY "+plan.groupBy.join(" "));
    if(plan.having)lines.push("HAVING "+plan.having);
    if(plan.orderBy?.length){
      const safeOrders=plan.orderBy.filter(order=>{
        if(/<LONG::IRI_RANK>|\bIRI_RANK\s*\(/i.test(order)&&!options.supportsIriRank)
          throw new Error("IRI_RANK sorting requires a verified Virtuoso capability.");
        if(/^DESC\s*\(/i.test(order)&&!options.supportsDescendingOrder)return false;
        return true;
      });
      if(safeOrders.length)lines.push("ORDER BY "+safeOrders.join(" "));
    }
    if(plan.limit!==undefined)lines.push("LIMIT "+plan.limit);
    if(plan.offset!==undefined)lines.push("OFFSET "+plan.offset);
  }
  return lines.join("\n");
}

export function createSparqlBuilder(profile?:GraphServerCompilerProfile|null):SparqlBuilder {
  const {brand,major}=identity(profile);
  const virtuoso=brand==="virtuoso"&&verifiedVirtuoso(profile,major);
  const caps=profile?.capabilities;
  const catalogue=getActiveSparqlBuilderCatalogue();
  const textSearchOperation=catalogueOperation(catalogue,profile,brand,major,"buildTextSearch");
  const textExcerptOperation=catalogueOperation(catalogue,profile,brand,major,"buildTextExcerpt");
  const rankOperation=catalogueOperation(catalogue,profile,brand,major,"buildResourceRank");
  const orderByOperation=catalogueOperation(catalogue,profile,brand,major,"buildOrderByClause")??(brand==="graphdb"?"GraphDBOrderBy":"PortableOrderBy");
  const tripleOperation=catalogueOperation(catalogue,profile,brand,major,"buildTripleOptions");
  const prologueOperation=catalogueOperation(catalogue,profile,brand,major,"buildPrologue");
  const uriLabelOperation=catalogueOperation(catalogue,profile,brand,major,"buildUriLabelPattern");
  const languageFilterOperation=catalogueOperation(catalogue,profile,brand,major,"buildLanguageFilter")??"LanguageFilterIf";
  // Full-text matching and excerpt rendering are independent capabilities.
  // bif:contains alone is sufficient to compile a Virtuoso text search;
  // vector/excerpt support must not disable the core matcher.
  // BIF text matching is gated by its own positive capability evidence,
  // not by a reported Virtuoso major version. The server-side FCT compiler
  // may not have the browser-hydrated builder catalogue in its process.
  const bifTextSearch=catalogue?textSearchOperation==="VirtuosoTextSearch":Boolean(brand==="virtuoso"&&caps?.bifContains);
  const virtuosoExcerpt=catalogue?textExcerptOperation==="VirtuosoSearchExcerpt":Boolean(virtuoso&&caps?.bifVector&&caps?.bifSearchExcerpt);
  const buildTextExcerptPlan=(value:string):SparqlTextExcerptPlan=>virtuosoExcerpt
    ? {kind:"virtuoso-search-excerpt",value,functionName:"bif:search_excerpt",vectorFunctionName:"bif:vector"}
    : {kind:"plain-string",value};
  const iriRank=catalogue?rankOperation==="VirtuosoLongIriRank":Boolean(virtuoso&&caps?.iriRank);
  const allowTripleOptions=catalogue?tripleOperation==="VirtuosoInputOptions":virtuoso;
  const allowVendorDirectives=catalogue?prologueOperation==="VirtuosoDefinePragmas":virtuoso;
  return Object.freeze({
    brand,majorVersion:major,supportsDescendingOrder:brand!=="graphdb",
    supportsIriRank:Boolean(virtuoso&&iriRank),
    buildQuery(plan:SparqlQueryPlan):string { return serializeQueryPlan(plan,{supportsDescendingOrder:brand!=="graphdb",supportsIriRank:Boolean(virtuoso&&iriRank)}); },
    buildTextSearchPattern(plan:SparqlTextPatternPlan):string {
      const value=plan.value;
      const text=plan.searchText.replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\r/g,"\\r").replace(/\n/g,"\\n").replace(/\t/g,"\\t");
      if(plan.kind==="virtuoso-full-text"){
        if(!bifTextSearch)throw new Error("Virtuoso full-text search is not available for this Graph Server.");
        return value+" bif:contains \""+text+"\" .";
      }
      return "FILTER (CONTAINS(LCASE(STR("+value+")), LCASE(\""+text+"\")))";
    },
    buildTextSearch(text:string,value:string):SparqlTextSearchPlan {
      const tokens=text.match(/[\p{L}\p{N}_]+/gu)??[];
      const excerpt=buildTextExcerptPlan(value);
      return bifTextSearch
        ? {kind:"virtuoso",searchText:text,tokens,excerpt}
        : {kind:"portable",tokens,excerpt};
    },
    buildTextExcerpt(value:string,tokens:readonly string[]):SparqlTextExcerptPlan {
      void tokens;
      return buildTextExcerptPlan(value);
    },
    buildResourceRank(variable:string):SparqlResourceRankPlan {
      const term=safeVariable(variable);
      return iriRank?{kind:"virtuoso-long-iri-rank",variable:term}:{kind:"lexical-string",variable:term};
    },
    buildSortMetadata():readonly SparqlBuilderSortMetadata[] {
      return catalogue?.sortMetadata??[];
    },
    buildOrderByClause(orders:readonly SparqlBuilderOrderInput[]):readonly SparqlBuilderOrder[] {
      const compiled:SparqlBuilderOrder[]=[];
      for(const order of orders){
        if(order.direction==="DESC"&&(orderByOperation==="GraphDBOrderBy"||brand==="graphdb"))continue;
        let expression:string;
        if(order.resourceRank){
          const term=safeVariable(order.expression);
          expression=iriRank?`<LONG::IRI_RANK>(${term})`:`STR(${term})`;
        }else{
          if(/<LONG::IRI_RANK>|\bIRI_RANK\s*\(/i.test(order.expression)&&!iriRank)
            throw new Error("IRI_RANK sorting requires a verified Virtuoso capability.");
          expression=order.expression;
        }
        compiled.push(Object.freeze({expression,direction:order.direction}));
      }
      return Object.freeze(compiled);
    },
    buildSortExpression(expression:string):string {
      if(/<LONG::IRI_RANK>|\bIRI_RANK\s*\(/i.test(expression)&&!iriRank)
        throw new Error("IRI_RANK sorting requires a verified Virtuoso capability.");
      return expression;
    },
    buildTripleOptions(attributes:Readonly<Record<string,string>>):readonly SparqlBuilderDirective[] {
      if(!allowTripleOptions)return [];
      const directives:SparqlBuilderDirective[]=[];
      const inference=(attributes.inference??"").trim();
      if(inference&&inference.toLowerCase()!=="none"&&(caps?.inferenceRuleSets.includes(inference)||Boolean(caps?.customInferenceRuleSets&&!isKnownVirtuosoInferenceRuleSet(inference))))
        directives.push({name:"input:inference",value:inference});
      const sameAs=attributes.same_as;
      if(isVirtuosoSameAs(sameAs)&&sameAs!==VirtuosoSameAs.Off&&caps?.sameAsValues.includes(sameAs))
        directives.push({name:"input:same-as",value:sameAs});
      return directives;
    },
    buildPrologue(attributes:Readonly<Record<string,string>>,includeSponger=false):readonly SparqlBuilderDirective[] {
      const directives:SparqlBuilderDirective[]=[];
      // Strict void-variable checking is enabled by default for verified
      // Virtuoso profiles; the query can explicitly opt out with "no".
      if(virtuoso&&attributes["strict-void-variable-checking"]!=="no")
        directives.push({name:"sql:signal-void-variables",value:"1",raw:true});
      if(!allowVendorDirectives)return Object.freeze(directives);
      const inference=(attributes.inference??"").trim();
      if(inference&&inference.toLowerCase()!=="none"&&(caps?.inferenceRuleSets.includes(inference)||Boolean(caps?.customInferenceRuleSets&&!isKnownVirtuosoInferenceRuleSet(inference))))
        directives.push({name:"input:inference",value:inference});
      const sameAs=attributes["same-as"];
      if(isVirtuosoSameAs(sameAs)&&sameAs!==VirtuosoSameAs.Off&&caps?.sameAsValues.includes(sameAs))
        directives.push({name:"input:same-as",value:sameAs});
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
    buildLanguageFilter(language:string,options:{includeIri:boolean;includeBlankNode:boolean;includeLanguageNeutralLiteral:boolean}): {kind:"if"|"coalesce";language:string;options?:{includeIri:boolean;includeBlankNode:boolean;includeLanguageNeutralLiteral:boolean}} {
      return languageFilterOperation==="LanguageFilterCoalesce"
        ? {kind:"coalesce",language}
        : {kind:"if",language,options:{...options}};
    },
    buildUriLabelPattern(input:{predicates:readonly string[];preferredLanguage:string}):string {
      if(uriLabelOperation!=="WikibaseLabelServicePattern") {
        return "VALUES ?p { "+input.predicates.map(uri=>"<"+uri+">").join(" ")+" } ?s ?p ?label . FILTER(isLiteral(?label))";
      }
      const languages=input.preferredLanguage.split(",").map(value=>value.trim().toLowerCase())
        .filter(value=>/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/.test(value));
      if(!languages.length)languages.push("en");
      if(!languages.includes("mul"))languages.push("mul");
      if(!languages.includes("en"))languages.push("en");
      const languageLiteral=JSON.stringify(languages.join(","));
      return [
        // Wikidata's human-readable property labels are attached to entity/P…,
        // not to the prop/direct/P… predicate IRIs used in result rows. Keep
        // ?s as the original URI (the cache key), but resolve its label through
        // the corresponding entity URI when it is a Wikidata property IRI.
        'BIND(IRI(REPLACE(STR(?s), "^http://www[.]wikidata[.]org/prop/(direct/|direct-normalized/)?", "http://www.wikidata.org/entity/")) AS ?labelSubject)',
        "SERVICE <http://wikiba.se/ontology#label> {",
        "  <http://www.bigdata.com/rdf#serviceParam> <http://wikiba.se/ontology#language> "+languageLiteral+" .",
        "  ?labelSubject <http://www.w3.org/2000/01/rdf-schema#label> ?label .",
        "}",
        "BIND(<http://www.w3.org/2000/01/rdf-schema#label> AS ?p)",
        "FILTER(isLiteral(?label))",
        'FILTER(STR(?label) != REPLACE(STR(?labelSubject), "^.*[/#]", ""))',
      ].join("\n");
    },
    allowsExtensionFunction(qualifiedName:string):boolean {
      const name=qualifiedName.toLowerCase();
      return name.startsWith("bif:")&&virtuoso&&BIF_SCALAR_FUNCTIONS.has(name.slice(4));
    },
  });
}

export const SPARQL_BUILDER_BIF_NAMESPACE = BIF_NS;