import {isValidRdfIri} from './rdf-iri';
export const graphStatisticKeys=['count','subjects','predicates','objects'] as const;
export type GraphStatisticKey=typeof graphStatisticKeys[number];
export type GraphStatistics={count:number|null;subjects?:number|null;predicates?:number|null;objects?:number|null};
export type PersonalGraphCount={iri:string;incomplete?:boolean}&GraphStatistics;
export type PersonalGraphNode={iri:string;label:string;own:number|null;total:number|null;statistics:Required<GraphStatistics>;rolled:Required<GraphStatistics>;actual:boolean;children:PersonalGraphNode[]};
export const tensorResultsPrefix=(base:string)=>`${base}/tensor/r/`;
export function isPersonalGraph(base:string,iri:string){return isValidRdfIri(iri)&&(iri===base||iri.startsWith(base+'/')||iri.startsWith(base+'#'));}
const empty=():Required<GraphStatistics>=>({count:0,subjects:0,predicates:0,objects:0});
const node=(iri:string,label:string):PersonalGraphNode=>({iri,label,own:0,total:0,statistics:empty(),rolled:empty(),actual:false,children:[]});
function graphStats(g:GraphStatistics & {incomplete?:boolean}):Required<GraphStatistics>{
 const s={count:g.count,subjects:g.subjects??(!g.incomplete&&g.count===0?0:null),predicates:g.predicates??(!g.incomplete&&g.count===0?0:null),objects:g.objects??(!g.incomplete&&g.count===0?0:null)};
 for(const key of graphStatisticKeys){const n=s[key];if(n!==null&&(!Number.isSafeInteger(n)||n<0||(!g.incomplete&&key!=='count'&&s.count!==null&&n>s.count)))throw new Error('Invalid graph statistics.');}
 return s;
}
function attachGraph(root:PersonalGraphNode,nodes:Map<string,PersonalGraphNode>,g:PersonalGraphCount,parts:readonly string[]){
 let parent=root,path=root.iri;
 for(const part of parts){path+=part;let child=nodes.get(path);if(!child){child=node(path,part);nodes.set(path,child);parent.children.push(child);}parent=child;}
 if(path!==g.iri||parent.actual)throw new Error('Duplicate or malformed graph inventory.');
 parent.actual=true;parent.statistics=graphStats(g);parent.own=g.count;
}
function rollTree(root:PersonalGraphNode):PersonalGraphNode{
 const roll=(n:PersonalGraphNode)=>{n.children.sort((a,b)=>a.iri.localeCompare(b.iri));n.children.forEach(roll);
  for(const key of graphStatisticKeys){const own=n.statistics[key],counts=n.children.map(c=>c.rolled[key]);const total=own===null||counts.some(c=>c===null)?null:own+counts.reduce<number>((sum,c)=>sum+(c??0),0);if(total!==null&&!Number.isSafeInteger(total))throw new Error('Graph count exceeds safe integer range.');n.rolled[key]=total;}n.total=n.rolled.count;
 };roll(root);return root;
}
const pathParts=(suffix:string)=>Array.from(suffix.matchAll(/[/#:?][^/#:?]*/g),m=>m[0]);
export function personalGraphTree(base:string,graphs:readonly PersonalGraphCount[]):PersonalGraphNode{
 const root=node(base,base),nodes=new Map([[base,root]]);
 for(const g of graphs){if(!isPersonalGraph(base,g.iri))throw new Error('Invalid personal graph inventory.');attachGraph(root,nodes,g,pathParts(g.iri.slice(base.length)));}
 return rollTree(root);
}
/** Root the inventory at the active FCT addr graph, preserving its descendants. */
export function graphAddressTree(addressGraph:string,graphs:readonly PersonalGraphCount[]):PersonalGraphNode{
 if(!isValidRdfIri(addressGraph))throw new Error('Invalid FCT address graph.');
 const root=node(addressGraph,addressGraph),nodes=new Map([[addressGraph,root]]);
 for(const g of graphs){
  if(!isValidRdfIri(g.iri))throw new Error('Invalid graph inventory.');
  if(g.iri===addressGraph){if(root.actual)throw new Error('Duplicate graph inventory.');root.actual=true;root.statistics=graphStats(g);root.own=g.count;continue;}
  if(!['/','#',':','?'].some(delimiter=>g.iri.startsWith(addressGraph+delimiter)))continue;
  attachGraph(root,nodes,g,pathParts(g.iri.slice(addressGraph.length)));
 }
 return rollTree(root);
}
/** Public trees retain exact RDF graph IRIs. The synthetic server root has no graph identity. */
export function graphServerTree(endpoint:string,graphs:readonly PersonalGraphCount[]):PersonalGraphNode{
 const root=node('',endpoint),nodes=new Map<string,PersonalGraphNode>([['',root]]);
 for(const g of graphs){if(!isValidRdfIri(g.iri))throw new Error('Invalid graph inventory.');
  const prefix=/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/#?]*/.exec(g.iri)?.[0]??/^[A-Za-z][A-Za-z0-9+.-]*:[^/#:?]*/.exec(g.iri)?.[0];
  if(!prefix)throw new Error('Invalid graph name.');attachGraph(root,nodes,g,[prefix,...pathParts(g.iri.slice(prefix.length))]);
 }return rollTree(root);
}
export function tensorGraphCounts(base:string,graphs:readonly PersonalGraphCount[]){return graphs.filter(g=>isPersonalGraph(base,g.iri)&&g.iri.startsWith(tensorResultsPrefix(base)));}
export function graphNodeCountTargets(node:PersonalGraphNode):string[]{return [...(node.actual?[node.iri]:[]),...node.children.flatMap(graphNodeCountTargets)];}
/** Delimiter-aware subtree scope, including new entries found after a refresh. */
export function graphSubtreeTargets(graphs:readonly PersonalGraphCount[],root:string):string[]{return graphs.filter(g=>!root||g.iri===root||['/','#',':','?'].some(d=>g.iri.startsWith(root+d))).map(g=>g.iri);}

/** Expansion state is presentation-only and survives conditional child unmounts. */
export function branchGraphIds(node:PersonalGraphNode):string[]{return node.children.length?[node.iri,...node.children.flatMap(branchGraphIds)]:[];}
export function setSubtreeExpanded(closed:ReadonlySet<string>,node:PersonalGraphNode,expanded:boolean):Set<string>{
 const next=new Set(closed);for(const id of branchGraphIds(node)){if(expanded)next.delete(id);else next.add(id);}return next;
}
