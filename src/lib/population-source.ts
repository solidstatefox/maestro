/** Registered population mode authoring capabilities. They confer no execution
 * authority and do not substitute a population until an evaluator is installed. */
export type PopulationSource = Readonly<{iri:string; attribute:string; label:string}>;
const MUI="gttp://ggg.maestro.ecosys/ns/ui#";
const sources:readonly PopulationSource[] = Object.freeze([
  Object.freeze({iri:MUI+"TensorPopulationSource",attribute:"tensor",label:"Tensor mode"}),
]);
export type PopulationSourceOffer = {uri:string;populationSource?:string;nodeTogglePlacement?:string;nodeToggleIcon?:string};
export type PopulationSourceToggle = Readonly<{provider:string;source:PopulationSource;icon:string}>;
export function populationSourceToggles(offers:readonly PopulationSourceOffer[]):PopulationSourceToggle[]{
  const candidates=offers.flatMap(offer=>{
    const source=sources.find(s=>s.iri===offer.populationSource);
    if(!source||offer.nodeTogglePlacement!==MUI+"RootNode"||!offer.nodeToggleIcon||!/^[a-z][a-z0-9-]*$/.test(offer.nodeToggleIcon))return [];
    return [{provider:offer.uri,source,icon:offer.nodeToggleIcon}];
  });
  // An ambiguous declaration cannot own a shared query attribute.
  return candidates.filter(c=>candidates.filter(other=>other.source.iri===c.source.iri).length===1);
}
export function populationSourceEnabled(attributes:Readonly<Record<string,string>>,source:PopulationSource):boolean{
  return attributes[source.attribute]==="true"||attributes[source.attribute]==="1";
}
export function populationSourceToggleMutation(offers:readonly PopulationSourceOffer[],provider:string,iri:string,attributes:Readonly<Record<string,string>>){
  const toggle=populationSourceToggles(offers).find(t=>t.provider===provider&&t.source.iri===iri);
  return toggle?{attribute:toggle.source.attribute,value:populationSourceEnabled(attributes,toggle.source)?"false":"true"}:undefined;
}
/** Data-plane clones must not expose authoring-only mode flags to FCT. */
export function populationSourceAttributes():readonly string[]{return sources.map(s=>s.attribute);}
