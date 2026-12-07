import rdf from "@zazuko/env";
import SHACLValidator from "rdf-validate-shacl";

type PreparedValidator = InstanceType<typeof SHACLValidator>;
const CACHE_LIMIT = 48;
const cache = new Map<string, PreparedValidator>();

/** Reuse the processor's prepared shape graph. The key must include the exact
 * shape triples and target set; callers add endpoint/session scope when known.
 * Validation data and reports are deliberately never cached. */
export function getPreparedShaclValidator(key:string, buildShapes:()=>unknown):PreparedValidator {
  const cached=cache.get(key);
  if(cached){cache.delete(key);cache.set(key,cached);return cached;}
  const shapes=buildShapes() as ConstructorParameters<typeof SHACLValidator>[0];
  const validator=new SHACLValidator(shapes,{factory:rdf});
  cache.set(key,validator);
  if(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value!);
  return validator;
}
export function clearPreparedShaclValidators():void {cache.clear();}
