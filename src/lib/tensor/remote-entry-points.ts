/** Trusted implementations available for authoring; endpoint capabilities are
 * verified lazily by the authorized executor, not by opening the editor. */
export const REMOTE_TENSOR_ENTRY_POINTS = ["graph.equivalence","graph.sharedClass","graph.neighborhoodJaccard","graph.shortestPath","graph.taxonomy","predicate.relationAgreement","predicate.rulealign","graph.synonym"] as const;
export function isRemoteTensorEntryPoint(entry:string):boolean{return (REMOTE_TENSOR_ENTRY_POINTS as readonly string[]).includes(entry);}
