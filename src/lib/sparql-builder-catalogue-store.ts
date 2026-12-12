/** Validated in-memory projection of the RDF GSProfile catalogue. */
export type SparqlBuilderMethod = "buildTextMatch" | "buildTextExcerpt" | "buildResourceRank" | "buildTripleOptions" | "buildPrologue";
export type SparqlBuilderTemplate = Readonly<{id:string;method:SparqlBuilderMethod;operation:string;requiresCapability:readonly string[];fallback?:string;isDefault:boolean}>;
export type SparqlBuilderProfile = Readonly<{id:string;brand:string;versionMajor:readonly number[];templates:readonly string[];sortToggles:readonly SparqlBuilderSortToggle[]}>;
export type SparqlBuilderSortToggle = Readonly<{id:string;provider:string;type:string;label:string;icon:string;direction:"ASC"|"DESC";sparql:string;requiresCapability:readonly string[]}>;
export type SparqlBuilderSortProvider = Readonly<{id:string;profile:string;sortButtons:readonly SparqlBuilderSortToggle[]}>;
export type SortToggleDefinition = Readonly<{id:string;provider:string;type:string;label:string;icon:string;direction:"ASC"|"DESC";sparql:string;onSort:(sparql:string,direction:"ASC"|"DESC")=>void}>;
export type SparqlBuilderCatalogue = Readonly<{version:string;defaultProfile:string;profiles:readonly SparqlBuilderProfile[];templates:readonly SparqlBuilderTemplate[];sortToggles:readonly SparqlBuilderSortToggle[];sortProviders:readonly SparqlBuilderSortProvider[];digest:string}>;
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
