"use client";
import { readClientShaclShapeTriples, validateClientShaclRows, type ShaclDataTriple } from "@/lib/client-record-shacl";
import { readSessionHydration } from "@/lib/client-digest-session";
import { personalShaclCacheScope } from "@/lib/shacl-prepared-cache";
import { personalContext } from "@/lib/client-personal-sparql";
import { getOrLoadPolicyRegistry } from "@/lib/policy-registry";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";
import type { ShaclValidationReport } from "@/lib/shacl-validation-report";
export type ProviderPolicyRows = Awaited<ReturnType<typeof readClientShaclShapeTriples>>;
export type ProviderValidationData = { focus: {iri:string;label:string}[]; triples: ShaclDataTriple[] };
const preparedPolicyIdentity = new WeakMap<ProviderPolicyRows,string>();
export async function loadProviderPolicy(shape:string,revision:number,signal:AbortSignal,scope:MaestroQueryScope):Promise<ProviderPolicyRows>{
  const ctx=await personalContext();
  const {snapshot}=await readSessionHydration(ctx.session);
  signal.throwIfAborted();
  const preparedIdentity=JSON.stringify([personalShaclCacheScope(ctx),snapshot?.seedRevision??"",revision,shape]);
  const rows=await getOrLoadPolicyRegistry("policy",preparedIdentity,`shape-closure:${shape}`,sharedSignal=>
    readClientShaclShapeTriples(shape,sharedSignal,scope,ctx,undefined,preparedIdentity,300_000),signal,"values",300_000);
  signal.throwIfAborted();
  if((await personalContext()).session!==ctx.session)throw new Error("Personal user session changed.");
  preparedPolicyIdentity.set(rows,preparedIdentity);
  return rows;
}
export async function validateProviderPage(shape:string,policy:ProviderPolicyRows,data:ProviderValidationData,signal:AbortSignal):Promise<ShaclValidationReport>{
  signal.throwIfAborted();
  if(!data.focus.length)throw new Error("Provider supplied no SHACL focus nodes.");
  const labels=new Map(data.focus.map(f=>[f.iri,f.label]));
  const report=await validateClientShaclRows(shape,data.focus[0].iri,policy,data.triples,data.focus.map(f=>f.iri),preparedPolicyIdentity.get(policy)??"");
  signal.throwIfAborted();
  return {...report,violations:report.violations.map(v=>({...v,message:`${labels.get(v.focusNode)||v.focusNode}: ${v.message}`}))};
}
