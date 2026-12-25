/** Validated in-memory projection of the RDF GSProfile catalogue. */
export type SparqlBuilderMethod = "buildTextSearch" | "buildTextExcerpt" | "buildResourceRank" | "buildOrderByClause" | "buildTripleOptions" | "buildPrologue" | "buildUriLabelPattern" | "buildLanguageFilter";
export type SparqlSortKind = "text" | "numeric" | "time" | "date";
export type SparqlBuilderSortMetadata = Readonly<{kind:SparqlSortKind;label:string;ascendingLabel:string;descendingLabel:string;ascendingIcon:string;descendingIcon:string;order:number}>;
export type SparqlBuilderTemplate = Readonly<{id:string;method:SparqlBuilderMethod;operation:string;requiresCapability:readonly string[];fallback?:string;isDefault:boolean}>;
export type SparqlBuilderProfile = Readonly<{id:string;brand:string;versionMajor:readonly number[];templates:readonly string[]}>;
export type SparqlBuilderCatalogue = Readonly<{version:string;defaultProfile:string;profiles:readonly SparqlBuilderProfile[];templates:readonly SparqlBuilderTemplate[];sortMetadata:readonly SparqlBuilderSortMetadata[];digest:string}>;
let active:SparqlBuilderCatalogue|null=null;
const listeners=new Set<()=>void>();
let revision=0;
function publish():void{revision+=1;for(const listener of listeners)listener();}
export function subscribeSparqlBuilderCatalogue(listener:()=>void):()=>void{listeners.add(listener);return()=>listeners.delete(listener);}
export function getSparqlBuilderCatalogueRevision():number{return revision;}
export function setActiveSparqlBuilderCatalogue(value:SparqlBuilderCatalogue|null):void{
  if(active?.digest===value?.digest)return;
  active=value;publish();
}
export function getActiveSparqlBuilderCatalogue():SparqlBuilderCatalogue|null{return active;}
/** Parse the four legal lexical forms of an RDF xsd:boolean literal. */
export function parseSparqlBuilderBoolean(value:string):boolean|null {
  switch(value.trim()) {
    case "true": case "1": return true;
    case "false": case "0": return false;
    default: return null;
  }
}
