/** Shared RDF vocabulary prefixes used by FCT XML and SPARQL serialization. */
export const RDF_PREFIXES = [
{prefix:"rdf",namespace:"http://www.w3.org/1999/02/22-rdf-syntax-ns#"},
{prefix:"rdfs",namespace:"http://www.w3.org/2000/01/rdf-schema#"},
{prefix:"owl",namespace:"http://www.w3.org/2002/07/owl#"},
{prefix:"xsd",namespace:"http://www.w3.org/2001/XMLSchema#"},
{prefix:"dcterms",namespace:"http://purl.org/dc/terms/"},
{prefix:"skos",namespace:"http://www.w3.org/2004/02/skos/core#"},
{prefix:"scot",namespace:"http://rdfs.org/scot/ns#"},
{prefix:"bookmark",namespace:"http://www.w3.org/2002/01/bookmark#"},
{prefix:"a",namespace:"http://www.w3.org/2000/10/annotation-ns#"},
{prefix:"sioc",namespace:"http://rdfs.org/sioc/ns#"},
{prefix:"schema",namespace:"https://schema.org/"},
{prefix:"foaf",namespace:"http://xmlns.com/foaf/0.1/"},
{prefix:"vcard",namespace:"http://www.w3.org/2006/vcard/ns#"},
{prefix:"vfct",namespace:"https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#"},
] as const;
export const RDF_PREFIX_TO_NAMESPACE: Readonly<Record<string,string>> = Object.freeze(Object.fromEntries(RDF_PREFIXES.map(({prefix,namespace})=>[prefix,namespace])));
export function expandRdfCurie(value:string):string {
 const match=/^([A-Za-z][A-Za-z0-9_-]*):(.+)$/.exec(value.trim());
 const namespace=match?RDF_PREFIX_TO_NAMESPACE[match[1]]:undefined;
 return namespace?namespace+match![2]:value;
}
export function compactRdfIri(value:string):string|undefined {
 for(const {prefix,namespace} of RDF_PREFIXES) if(value.startsWith(namespace)&&value.length>namespace.length) return prefix+":"+value.slice(namespace.length);
 return undefined;
}
