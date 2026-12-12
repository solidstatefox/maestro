/** Shared in-memory projection of the validated RDF builder catalogue. */
export type SparqlBuilderMethod = "buildTextMatch" | "buildTextExcerpt" | "buildResourceRank" | "buildTripleOptions" | "buildPrologue";
export type SparqlBuilderTemplate = Readonly<{id:string;method:SparqlBuilderMethod;operation:string;requiresCapability:readonly string[];fallback?:string;isDefault:boolean}>;
export type SparqlBuilderDialect = Readonly<{id:string;brand:string;versionMajor:readonly number[];templates:readonly string[]}>;
export type SparqlBuilderCatalogue = Readonly<{version:string;defaultDialect:string;dialects:readonly SparqlBuilderDialect[];templates:readonly SparqlBuilderTemplate[];digest:string}>;
let active:SparqlBuilderCatalogue|null=null;
export function setActiveSparqlBuilderCatalogue(value:SparqlBuilderCatalogue|null):void{active=value;}
export function getActiveSparqlBuilderCatalogue():SparqlBuilderCatalogue|null{return active;}

/** Parse the four legal lexical forms of an RDF xsd:boolean literal. */
export function parseSparqlBuilderBoolean(value:string):boolean|null {
  switch(value.trim()) {
    case "true": case "1": return true;
    case "false": case "0": return false;
    default: return null;
  }
}
