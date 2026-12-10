import { fctQueryTreeApi, serializeFctQuery, type FctQueryTree } from "./fct-query-api";
import { isPersonalGraph } from "./personal-graph-tree";
import { validGraphServerUrl } from "./graph-server-directory";

/** Same Home tree reset as the AppBar, but operate on an isolated snapshot.
 * The destination is the personal graph server, not the previous Browse server. */
export function personalGraphHomeHref(tree:FctQueryTree,base:string,graph:string,server:string,location:string):string {
  const endpoint=validGraphServerUrl(server);
  if(!endpoint||!isPersonalGraph(base,graph)||graph.includes("@"))throw new Error("Invalid personal graph Home destination.");
  return graphServerHomeHref(tree,graph,endpoint,location);
}

export function graphServerHomeHref(tree:FctQueryTree,graph:string,server:string,location:string):string {
  const endpoint=validGraphServerUrl(server);
  if(!endpoint||graph.includes("@")||!(graph==="$ALL$"||/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(graph)))throw new Error("Invalid graph Home destination.");
  const home=fctQueryTreeApi.resetQuery(tree);
  const destination={...home,attributes:{...home.attributes,graph,addr:`${graph}@${endpoint}`}};
  const url=new URL(location);
  url.search="";url.hash="";
  url.searchParams.set("q",serializeFctQuery(destination));
  return url.href;
}
