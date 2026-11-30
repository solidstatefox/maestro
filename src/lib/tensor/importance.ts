import type {FunctionReference} from "./axis-specification";
import type {TensorCatalog} from "./catalog";
import {MUI,validateParameters} from "./catalog";
import {scalarAggregation} from "./scalar-aggregation";
export const DEFAULT_IMPORTANCE = 5;
export const importanceScale = [["1","Hardly matters"],["2–3","Nice to have"],["4–5","Somewhat important"],["6–7","Important"],["8–9","Very important"],["10","Extremely important"]] as const;
export const importanceDescription = (n:number) => importanceScale[n===1?0:n<=3?1:n<=5?2:n<=7?3:n<=9?4:5][1];
export function normalizedWeights(weights: readonly number[]): number[] {
  const sum=weights.reduce((a,b)=>a+b,0);return weights.map(w=>sum>0?w/sum:0);
}
export function effectiveWeights(properties: readonly {weight:number;features:readonly number[]}[]) {
  const shares=normalizedWeights(properties.map(p=>p.weight));
  return properties.map((p,i)=>({share:shares[i],local:normalizedWeights(p.features),effective:normalizedWeights(p.features).map(f=>f*shares[i])}));
}

export type ImportanceFeature={id:string;weight:number;unionId?:string};
export type ImportanceProperty={weight:number;features:readonly ImportanceFeature[];unionAggregations?:Readonly<Record<string,FunctionReference>>};
/** All alternative weights are scalar inputs on the unit scale, with equal input weights.
 * The configured aggregate is independent of which candidate wins. */
export function aggregateUnionImportance(registry:TensorCatalog,weights:readonly number[],ref?:FunctionReference):number {
  if(!weights.length||weights.some(w=>!Number.isInteger(w)||w<1||w>10))throw new Error("Invalid union importance");
  if(weights.length===1)return weights[0];
  const d=registry.get(ref?.iri??MUI+"WeightedRadialRMS",ref?.version);
  if(d.kind!=="AggregationFunction"||!registry.isEligible(d)||!Object.hasOwn(scalarAggregation,d.entryPoint))throw new Error("Unavailable union importance aggregate");
  const q=scalarAggregation[d.entryPoint](weights.map(w=>w/10),weights.map(()=>1),validateParameters(d,ref?.metadata??{}));
  if(!Number.isFinite(q)||q<0||q>1)throw new Error("Invalid union aggregate output");
  return q*10;
}
export function groupedImportance(registry:TensorCatalog,properties:readonly ImportanceProperty[]) {
  const groups=properties.map(p=>{
    const grouped=new Map<string,ImportanceFeature[]>();
    for(const f of p.features){const key=f.unionId?`union:${f.unionId}`:`feature:${f.id}`;const group=grouped.get(key)??[];group.push(f);grouped.set(key,group);}
    return [...grouped.values()].map(members=>({members,weight:members[0].unionId?aggregateUnionImportance(registry,members.map(f=>f.weight),p.unionAggregations?.[members[0].unionId]):members[0].weight}));
  });
  const result=effectiveWeights(properties.map((p,i)=>({weight:p.weight,features:groups[i].map(g=>g.weight)})));
  return result.map((r,i)=>({share:r.share,groups:groups[i].map((g,j)=>({...g,local:r.local[j],effective:r.effective[j]})),features:properties[i].features.map(f=>{const j=groups[i].findIndex(g=>g.members.includes(f)),g=groups[i][j],fraction=f.weight/g.members.reduce((a,m)=>a+m.weight,0);return {...f,local:r.local[j]*fraction,effective:r.effective[j]*fraction};})}));
}
