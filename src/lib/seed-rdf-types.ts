/** Serialized terms from the existing static graph seed pipeline. */
export type SeedTerm = {termType:"NamedNode"|"BlankNode"|"Literal";value:string;language?:string;datatype?:{value:string}};
export type SeedTriple = {subject:SeedTerm;predicate:SeedTerm;object:SeedTerm};
