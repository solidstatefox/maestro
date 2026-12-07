import rdf from "@zazuko/env";
import SHACLValidator from "rdf-validate-shacl";

type PreparedValidator = InstanceType<typeof SHACLValidator>;
const CACHE_LIMIT = 48;
const cache = new Map<string, PreparedValidator>();
/** Non-secret identity for a personal validation session. Shape triples are
 * also part of every cache key, so seed/policy edits invalidate on content. */
export function personalShaclCacheScope(context:{addr:string;session:{graphStore:string;graphPrefix:string;authType:string;webId?:string;webIdUri?:string;oauthProfileUrl?:string;username?:string;userName?:string}}):string {
  const session=context.session;
  return JSON.stringify([context.addr,session.graphStore,session.graphPrefix,session.authType,
    session.webIdUri??session.webId??session.oauthProfileUrl??session.userName??session.username??""]);
}


/** Reuse the processor's prepared shape graph. The key must include the exact
 * shape triples and target set; callers add endpoint/session scope when known.
 * Validation data and reports are deliberately never cached. */
export function getPreparedShaclValidator(key:string, buildShapes:()=>unknown, factory:typeof rdf = rdf):PreparedValidator {
  const cached=cache.get(key);
  if(cached){cache.delete(key);cache.set(key,cached);return cached;}
  const shapes=buildShapes() as ConstructorParameters<typeof SHACLValidator>[0];
  const validator=new SHACLValidator(shapes,{factory});
  cache.set(key,validator);
  if(cache.size>CACHE_LIMIT)cache.delete(cache.keys().next().value!);
  return validator;
}
export function clearPreparedShaclValidators():void {cache.clear();}
