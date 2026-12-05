import {snapshotMaestroKinds,type snapshotMaestroKindDefinitions} from "../maestro-kinds";
import {decodeTensorEvidence} from "./evidence";
import {MUI} from "./registry";
import {resolveTensorOperand} from "./operand";
import type {TensorExecutionPlan} from "./execution-plan";
export type ProviderResolvedAggregationBinding=Readonly<{row:number;nodeId:string;value:number}>;
/** Convert query-node evidence into finite numeric values before it crosses the worker boundary. */
export function resolveProviderAggregationBindings(plan:TensorExecutionPlan,response:{status:number;partial:boolean;scope:string;bytes:ArrayBuffer},kinds:ReturnType<typeof snapshotMaestroKindDefinitions>):readonly ProviderResolvedAggregationBinding[]{
 const payload=JSON.parse(new TextDecoder().decode(response.bytes)) as unknown;
 const evidence=decodeTensorEvidence(plan.authoring,plan.projection,{status:response.status,partial:response.partial,scope:response.scope,payload});
 const kindSnapshot=snapshotMaestroKinds(kinds),nodeIds=[...new Set(plan.projection.columns.map(column=>column.branchId))],values:ProviderResolvedAggregationBinding[]=[];
 for(let row=0;row<evidence.rows.length;row++)for(const nodeId of nodeIds){const term=evidence.rows[row].bindings[nodeId];if(!term)continue;try{const resolved=resolveTensorOperand(term,MUI+"TensorNumberPair",kindSnapshot),value=Number(resolved.value);if(Number.isFinite(value))values.push(Object.freeze({row,nodeId,value}));}catch{/* An unused nonnumeric binding is not an execution error. */}}
 return Object.freeze(values);
}
