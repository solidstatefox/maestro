/** Centralized IRI/CURIE processing for FCT XML, SPARQL compilation, and URI presentation. */
export const FCT_RDF_PREFIXES = [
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
export const FCT_RDF_PREFIX_TO_NAMESPACE: Readonly<Record<string,string>> = Object.freeze(
  Object.fromEntries(FCT_RDF_PREFIXES.map(({prefix,namespace})=>[prefix,namespace])),
);

let activePrefixToNamespace: Readonly<Record<string,string>> = FCT_RDF_PREFIX_TO_NAMESPACE;
const generatedPrefixToNamespace = new Map<string,string>();
const generatedNamespaceToPrefix = new Map<string,string>();
let nextGeneratedNamespacePrefix = 1;

function generatedNamespacePrefix(namespace:string,reserved:Readonly<Record<string,string>>={}):string {
  const existing=generatedNamespaceToPrefix.get(namespace);
  if(existing&&(!reserved[existing]||reserved[existing]===namespace))return existing;
  let prefix="";
  do { prefix=`ns${nextGeneratedNamespacePrefix++}`; }
  while(Object.prototype.hasOwnProperty.call(activePrefixToNamespace,prefix)||
    Object.prototype.hasOwnProperty.call(reserved,prefix)||generatedPrefixToNamespace.has(prefix));
  generatedNamespaceToPrefix.set(namespace,prefix);
  generatedPrefixToNamespace.set(prefix,namespace);
  return prefix;
}

type PrefixFactory = {
  compact(value:string):string|undefined;
  namespace(prefix:string):string|undefined;
  declarations(prefixes:Iterable<string>):Record<string,string>;
};
function createPrefixFactory(providers:Readonly<Record<string,string>>={}):PrefixFactory {
  const prefixToNamespace:Record<string,string>={...FCT_RDF_PREFIX_TO_NAMESPACE,...Object.fromEntries(generatedPrefixToNamespace)};
  for(const [prefix,namespace] of Object.entries(providers)) {
    if(/^[A-Za-z][A-Za-z0-9_-]*$/.test(prefix)&&/^https?:\/\//i.test(namespace))prefixToNamespace[prefix]=namespace;
  }
  const namespaceToPrefix=new Map(Object.entries(prefixToNamespace).map(([prefix,namespace])=>[namespace,prefix]));
  return {
    compact(value){
      let match:{prefix:string;namespace:string}|undefined;
      for(const [namespace,prefix] of namespaceToPrefix)if(value.startsWith(namespace)&&value.length>namespace.length&&(!match||namespace.length>match.namespace.length))match={prefix,namespace};
      if(!match){
        const hash=value.lastIndexOf("#"),slash=value.lastIndexOf("/"),colon=value.lastIndexOf(":");
        const split=hash>=0?hash+1:slash>=0?slash+1:colon>=0?colon+1:-1;
        if(split>0&&split<value.length){
          const namespace=value.slice(0,split),local=value.slice(split);
          if(/^(?:[A-Za-z0-9_]|%[0-9A-Fa-f]{2})(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})*$/.test(local)){
            const prefix=generatedNamespacePrefix(namespace,prefixToNamespace);
            prefixToNamespace[prefix]=namespace;namespaceToPrefix.set(namespace,prefix);match={prefix,namespace};
          }
        }
      }
      return match?match.prefix+":"+value.slice(match.namespace.length):undefined;
    },
    namespace(prefix){return prefixToNamespace[prefix];},
    declarations(prefixes){const result:Record<string,string>={};for(const prefix of new Set(prefixes)){const ns=prefixToNamespace[prefix]??generatedPrefixToNamespace.get(prefix);if(ns)result[prefix]=ns;}return result;},
  };
}

export type FctIriNamespaceScope = Element | Readonly<Record<string,string>>;
export type FctIriContext = {
  expand(value:string,scope?:FctIriNamespaceScope):string;
  compact(iri:string):string|undefined;
  equals(left:string,right:string,leftScope?:FctIriNamespaceScope,rightScope?:FctIriNamespaceScope):boolean;
  namespace(prefix:string):string|undefined;
  declarations(prefixes?:Iterable<string>):Record<string,string>;
  collectExpressionPrefixes(source:string):string[];
};

/** Create an isolated processing context. Query-local namespaces override active providers. */
export function createFctIriContext(queryNamespaces:Readonly<Record<string,string>>={}):FctIriContext {
  const factory=createPrefixFactory({...activePrefixToNamespace,...queryNamespaces});
  const usedPrefixes=new Set<string>();
  const namespaceAt=(prefix:string,scope?:FctIriNamespaceScope):string|undefined=>{
    if(scope&&typeof (scope as Element).lookupNamespaceURI==="function")return (scope as Element).lookupNamespaceURI(prefix)??undefined;
    return scope?(scope as Readonly<Record<string,string>>)[prefix]??factory.namespace(prefix):factory.namespace(prefix);
  };
  const expand=(value:string,scope?:FctIriNamespaceScope)=>{
    if(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value))return value;
    const match=/^([A-Za-z][A-Za-z0-9._-]*):(.+)$/.exec(value.trim());
    if(!match)return value;
    const namespace=namespaceAt(match[1],scope);
    return namespace?namespace+match[2]:value;
  };
  const collectExpressionPrefixes=(source:string):string[]=>{
    let code="",quote="",inIri=false,escaped=false;
    for(let i=0;i<source.length;i++){
      const ch=source[i];
      if(quote){if(escaped)escaped=false;else if(ch==="\\")escaped=true;else if(ch===quote)quote="";code+=" ";continue;}
      if(inIri){if(ch===">")inIri=false;code+=" ";continue;}
      if(ch==="\""||ch==="'"){quote=ch;code+=" ";continue;}
      if(ch==="<"&&/^[A-Za-z][A-Za-z0-9+.-]*:/.test(source.slice(i+1))){inIri=true;code+=" ";continue;}
      code+=ch;
    }
    const prefixes=[...new Set([...code.matchAll(/(?:^|[^A-Za-z0-9_-])([A-Za-z][A-Za-z0-9_-]*):(?=[A-Za-z0-9_])/g)].map(m=>m[1]))];
    prefixes.forEach(prefix=>usedPrefixes.add(prefix));
    return prefixes;
  };
  return {
    expand,
    compact(iri){const curie=factory.compact(iri);if(curie)usedPrefixes.add(curie.slice(0,curie.indexOf(":")));return curie;},
    equals(left,right,leftScope,rightScope){return expand(left,leftScope)===expand(right,rightScope);},
    namespace(prefix){return factory.namespace(prefix);},
    declarations(prefixes){if(prefixes)for(const p of prefixes)usedPrefixes.add(p);return factory.declarations(usedPrefixes);},
    collectExpressionPrefixes,
  };
}

/** Register namespace prefixes discovered by Maestro's active namespace providers. */
export function setFctIriPrefixProviders(providers:Readonly<Record<string,string>>) {
  activePrefixToNamespace=Object.freeze(Object.fromEntries(
    Object.entries(providers).filter(([prefix,namespace])=>/^[A-Za-z][A-Za-z0-9_-]*$/.test(prefix)&&/^https?:\/\//i.test(namespace)),
  ));
}
export function compactFctIri(iri:string):string|undefined {return createFctIriContext().compact(iri);}
export function activeFctIriPrefixMap():Readonly<Record<string,string>> {return activePrefixToNamespace;}
