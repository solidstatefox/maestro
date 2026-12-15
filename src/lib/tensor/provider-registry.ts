"use client";
import {REMOTE_TENSOR_ENTRY_POINTS} from "./remote-entry-points";
import {loadTensorRegistry} from "./client-registry";
import type {TensorCatalog} from "./catalog";
import type {MaestroProviderBrowserApi} from "../maestro-provider-dom";
/** A registry snapshot belongs to a current approved mount. The editor and
 * computation share the read. No independent actor or global catalog state. */
const catalogs=new WeakMap<AbortSignal,Promise<TensorCatalog>>();
const resolvedCatalogs=new WeakMap<AbortSignal,TensorCatalog>();
export function getCachedProviderTensorRegistry(signal:AbortSignal):TensorCatalog|undefined { return signal.aborted?undefined:resolvedCatalogs.get(signal); }
export function providerTensorRegistry(api:MaestroProviderBrowserApi,signal:AbortSignal,retained?:TensorCatalog):Promise<TensorCatalog> {
  const {scope}=api.getWorkspaceContext(signal);
  let pending=catalogs.get(signal);
  if(!pending&&retained){pending=Promise.resolve(retained);catalogs.set(signal,pending);}
  if(!pending){
    pending=(async()=>{
      // Seed RDF is intentionally excluded from login/startup. The first
      // approved Resemblance or Axis registry request owns this synchronization.
      const {ensurePersonalTensorSeed}=await import("../client-graph-seed");
      await ensurePersonalTensorSeed(signal,scope);
      signal.throwIfAborted();api.getWorkspaceContext(signal);
      const {registry,personalError}=await loadTensorRegistry(signal,{predicateEntryPoints:REMOTE_TENSOR_ENTRY_POINTS},true,scope);
      signal.throwIfAborted();api.getWorkspaceContext(signal);
      if(personalError)throw new Error(`Personal Tensor registry: ${personalError}`);
      resolvedCatalogs.set(signal,registry);
      return registry;
    })();
    catalogs.set(signal,pending);
    pending.catch(()=>catalogs.delete(signal));
  }
  return pending;
}
