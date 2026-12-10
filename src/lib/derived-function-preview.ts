import type { SparqlBindingTerm } from "./fct-sparql-translator";
import { validateInlineFctExpression } from "./fct-inline-expressions";
/** A real source binding comes from compileFctAnalysisObservations against the
 * current Results page, not a local stand-in or a relocated FCT VIEW. */
const IRI=/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\\u0000-\u0020]+$/i;
/** Output is a SPARQL term, not executable user text. */
export function sampleBindingTerm(term:SparqlBindingTerm):string {
  if(term.type==="uri"||term.type==="iri") {
    if(!IRI.test(term.value))throw new Error("Sample contains an invalid IRI.");
    return `<${term.value}>`;
  }
  if(term.type!=="literal")throw new Error("Sample is not a URI or literal RDF value.");
  const literal=JSON.stringify(term.value).replace(/\\u2028|\\u2029/g," ");
  if(term["xml:lang"]){
    if(!/^[a-z]{1,8}(?:-[a-z0-9]{1,8})*$/i.test(term["xml:lang"]))throw new Error("Sample has an invalid language tag.");
    return `${literal}@${term["xml:lang"]}`;
  }
  if(term.datatype && term.datatype!=="string"){
    if(!IRI.test(term.datatype))throw new Error("Sample has an invalid datatype IRI.");
    return `${literal}^^<${term.datatype}>`;
  }
  return literal;
}
/** Resolve the value entering a pipeline stage from the stages that precede it.
 * A null active stage means the Pipeline tab: show the input to its final pass. */
export function derivedPipelineInputExpression<T extends string>(
  sourceId: string,
  pipeline: readonly T[],
  activePass: T | null,
  buildPass: (pass: T, inputExpression: string) => string,
): string {
  const activeIndex = activePass === null ? pipeline.length - 1 : pipeline.indexOf(activePass);
  const prefixLength = activeIndex < 0 ? 0 : activeIndex;
  return pipeline.slice(0, prefixLength).reduce(
    (input, pass) => buildPass(pass, input),
    `?${sourceId}`,
  );
}
/** Preview evaluates on the selected graph server with one *real* FCT-sampled
 * binding; never calculate with JS approximations or invent missing values. */
export function derivedSampleExpressionQuery(sourceId:string,expression:string,sample:SparqlBindingTerm):string {
  const referenced=validateInlineFctExpression(expression,new Set([sourceId]));
  if(referenced.length!==1||referenced[0]!==sourceId)
    throw new Error("Preview supports expressions using the sampled source binding. Other Query Tree bindings require a joint scope preview.");
  return `PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>\nSELECT (${expression} AS ?previewOutput) WHERE { VALUES ?${sourceId} { ${sampleBindingTerm(sample)} } } LIMIT 1`;
}
