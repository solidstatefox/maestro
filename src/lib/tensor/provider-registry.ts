"use client";
import {loadTensorRegistry} from "./client-registry";
import type {TensorRegistry} from "./registry";
import type {MaestroProviderBrowserApi} from "../maestro-provider-dom";
/** A registry snapshot belongs to a current approved mount. The editor and
 * computation share the read. No independent actor or global catalog state. */
const catalogs=new WeakMap<AbortSignal,Promise<TensorRegistry>>();
export function providerTensorRegistry(api:MaestroProviderBrowserApi,signal:AbortSignal):Promise<TensorRegistry> {
  const {scope}=api.getWorkspaceContext(signal);
  let pending=catalogs.get(signal);
  if(!pending){
    pending=loadTensorRegistry(signal,{},true,scope).then(({registry,personalError})=>{
      signal.throwIfAborted();api.getWorkspaceContext(signal);
      if(personalError)throw new Error(`Personal Tensor registry: ${personalError}`);
      return registry;
    });
    catalogs.set(signal,pending);
    pending.catch(()=>catalogs.delete(signal));
  }
  return pending;
}
