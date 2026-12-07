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
if(typeof window!=="undefined"){
  window.addEventListener("maestro:personal-session-cleared",clearPreparedShaclValidators);
  window.addEventListener("maestro:auth-bootstrap-updated",clearPreparedShaclValidators);
}

const validationQueues = new WeakMap<PreparedValidator, Promise<void>>();
/** The package reuses prepared ShapesGraph state, but validate() mutates its
 * current data graph and validation engine. Serialize calls per cached
 * validator so concurrent Records/History visits cannot cross-contaminate. */
export async function validateWithPreparedShaclValidator<T>(
  key:string,
  buildShapes:()=>unknown,
  validate:(validator:PreparedValidator)=>Promise<T>,
  factory:typeof rdf = rdf,
):Promise<T> {
  const validator=getPreparedShaclValidator(key,buildShapes,factory);
  const previous=validationQueues.get(validator)??Promise.resolve();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const queued=previous.then(()=>gate);
  validationQueues.set(validator,queued);
  await previous;
  try { return await validate(validator); }
  finally {
    release();
    if(validationQueues.get(validator)===queued)validationQueues.delete(validator);
  }
}
