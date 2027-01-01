"use client";
import { facetButtonFactory, completeFacetButton } from "@/components/ui/facet-button-factory";
import { ErrorDetails } from "@/components/ui/error-details";
import { Children, isValidElement, useEffect, useLayoutEffect, useRef, useMemo, useState, type ReactNode, type ReactElement } from "react";
import { Braces, SquareFunction, Pencil, Check, Copy, ArrowRight, ArrowUp, ArrowDown, LoaderCircle, Plus, Trash2, RefreshCw, ChevronDown } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { createCopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton } from "@/components/ui/input-group";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { CodeBlock } from "@/components/ui/code-block";


import { LeftWidgetButtonTray, type LeftWidgetTrayAction } from "@/components/ui/left-widget-button-tray";
import type { DerivedRegexField } from "@/lib/fct-derived-facets";
import type { FctResult } from "@/canvas/utils/fct-response";
import { NamedRegexCreateButton } from "@/canvas/left/named-regex-facet";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { ProviderIcon } from "@/components/ui/provider-icon";
import { useFctQuery, type FctQueryNode } from "@/lib/fct-query";
import { discoverApprovedRegexDerivations } from "@/lib/client-derived-facet-providers";
import type { MaestroQueryScope, MaestroQueryViewCoordinator } from "@/lib/app-lifecycle/query-view-ownership";
import {
  spawnRegexDerivedFacets,
  spawnInlineDerivedFacet,
  editInlineDerivedFacet,
  editRegexDerivedFacet,
  moveDerivedFacetViewToParent,
} from "@/lib/fct-derived-facets";
import {
  DERIVED_FUNCTION_CATALOG,
  DERIVED_FUNCTION_GROUPS,
  DERIVED_RADIX_OPTIONS,
  buildDerivedFunctionChain,
  type DerivedFunctionStep,
  type DerivedRadix,
} from "@/lib/derived-function-catalog";
import {
  DERIVED_TEXT_CATALOG,
  buildDerivedTextChain,
  type DerivedTextStep,
  type DerivedTextOperation,
} from "@/lib/derived-text-catalog";
import {
  supportedRadixConversionsForServer,
} from "@/lib/derived-radix-capabilities";
import { Tabs,TabsList,TabsTrigger,TabsContent } from "@/components/ui/tabs";
import { toLabel } from "@/lib/uri-labels";
import { serializeFctQuery } from "@/lib/fct-query";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { derivedPipelineInputExpression } from "@/lib/derived-function-preview";
import { buildDerivedSwitchExpression, type DerivedSwitchCase } from "@/lib/derived-switch";
import { buildBifFunctionExpression, defaultBifArguments, type DerivedBifStage } from "@/lib/derived-bif-catalog";
import { loadGraphServerBifCatalog, type BifFunctionMetadata, type BifCatalogProgress } from "@/lib/server-metadata";
import { compileFctAnalysisObservations, compileFctScopeToSparql, type SparqlBindingTerm, type SparqlJsonResults } from "@/lib/fct-sparql-translator";

import { graphServerUrlMatches } from "@/lib/graph-server-health";
import type { EndpointOption } from "@/canvas/top/appbar";

const CopyGraphServerButton = createCopyButton(<Copy className="size-3.5" aria-hidden="true"/>, <Check className="size-3.5" aria-hidden="true"/>, ["Copy graph server information", "Copied"]);
const CopyExpressionButton = createCopyButton(<Copy className="size-3.5" aria-hidden="true"/>, <Check className="size-3.5" aria-hidden="true"/>, ["Copy", "Copied"]);


type DiscoveryAuthority = { coordinator: MaestroQueryViewCoordinator; scope: MaestroQueryScope; generation: number; sessionKey: string };
const isCancelled = (error: unknown) => Boolean(error && typeof error === "object" && "name" in error && error.name === "AbortError");
type NativeOptionProps = { value?: string; disabled?: boolean; children?: ReactNode; label?: string };
function StyledSelect({value,onChange,children,disabled,className,title,...props}:{value:string;onChange:(event:{target:{value:string}})=>void;children:ReactNode;disabled?:boolean;className?:string;title?:string;"aria-label"?:string}) {
  const items:ReactNode[]=[];
  let placeholder:string|undefined;
  const append=(nodes:ReactNode[])=>Children.forEach(nodes,child=>{
    if(!isValidElement(child))return;
    const element=child as ReactElement<NativeOptionProps>;
    if(element.type==="option"){
      const option=element.props;
      const optionValue=String(option.value??"");
      if(!optionValue){placeholder=String(option.children??"");return;}
      items.push(<SelectItem key={optionValue} value={optionValue} disabled={option.disabled}>{option.children}</SelectItem>);
    }else if(element.type==="optgroup"){
      const group=element.props;
      items.push(<SelectItem key={"group-"+items.length} value={"__group_"+items.length} disabled>{group.label}</SelectItem>);
      append(Children.toArray(group.children));
    }
  });
  append(Children.toArray(children));
  return <Select value={value} onValueChange={next=>onChange({target:{value:next}})} disabled={disabled}>
    <SelectTrigger className={className} title={title} {...props}><SelectValue placeholder={placeholder}/></SelectTrigger>
    <SelectContent>{items}</SelectContent>
  </Select>;
}

/** Generic action: the approval-filtered SHACL provider defines which
 * predicates and capture fields apply, never a hard-coded email name in JSX. */
export function DerivedFacetButton({ source, coordinator, scope, generation, sessionKey, approvalRevision, enabledProviderUris }: DiscoveryAuthority & { source: FctQueryNode; approvalRevision: number; enabledProviderUris?: readonly string[] }) {
  const { tree, replaceTree } = useFctQuery();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const controller=useRef<AbortController|null>(null);
  useLayoutEffect(() => { setBusy(false); setError(""); return () => { controller.current?.abort(); controller.current=null; }; }, [source.id,source.attributes.iri,coordinator,scope.tab,scope.ribbon,generation,sessionKey,approvalRevision,tree,enabledProviderUris]);
  const extract=async () => {
    if (busy) return;
    controller.current?.abort();
    const next=new AbortController(); controller.current=next;
    setBusy(true); setError("");
    try {
      // Revalidate approvals at click time so revocations never apply stale fields.
      const discoveredFields = await coordinator.execute(scope, signal => discoverApprovedRegexDerivations(source.attributes.iri || "", signal, scope), next.signal, generation, {personalSessionKey:sessionKey});
      const currentFields = enabledProviderUris
        ? discoveredFields.filter(field => enabledProviderUris.includes(field.providerUri ?? ""))
        : discoveredFields;
      if (next.signal.aborted || !coordinator.isPersonalForegroundScope(scope,generation,sessionKey)) return;
      if (!currentFields.length) { setError("Derived facet provider approval changed; refresh this facet."); return; }
      replaceTree(spawnRegexDerivedFacets(tree,source.id,currentFields));
    } catch (error) {
      if (!next.signal.aborted && !isCancelled(error)) setError(error instanceof Error ? error.message : "Derived facet creation failed.");
    } finally {if (controller.current===next) {setBusy(false);controller.current=null;}}
  };
  return <div className="inline-flex items-center gap-1">
    <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<Braces className="size-4" />), {"type":"button", "disabled":(busy), "className":"disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-ring", "onClick":(() => void extract()), "aria-label":"Extract approved derived facets"})} /><TooltipContent>Extract fields using an approved facet provider</TooltipContent></Tooltip>
    {error && <ErrorDetails prefix="Facet provider" error={error} />}
  </div>;
}

/** An approved provider is a condition for offering the action at all, and
 * unapproved actions must not occupy a direct or overflow slot. The lookup is
 * cancelled on facet changes/unmount; discovery failures stay distinguishable
 * from a confirmed empty provider set. */
/** The user-authored computation is independent from personal-provider discovery.
 * This dialog deliberately does not provide a duplicate Variables popover:
 * the Query Tree's canonical ?id column is the expression reference source. */
/** Structured mathematical functions and a SPARQL expression are alternative
 * authoring surfaces for the same FCT derived-facet concept. No IF/THEN widget:
 * conditionals belong in the free-form expression editor. */
export function InlineDerivedFacetButton({
  source,
  editNode,
  coordinator,
  scope,
  generation,
  pageTerms,
  fctEndpoints,
}: {
  source: FctQueryNode;
  editNode?: FctQueryNode;
  coordinator: MaestroQueryViewCoordinator;
  scope: MaestroQueryScope;
  generation: number;
  pageTerms: readonly SparqlBindingTerm[];
  fctEndpoints: EndpointOption[];
}) {
  const {tree,replaceTree}=useFctQuery();
const queryServerUrl = (tree.attributes.addr ?? "").split("@").slice(1).join("@").trim();
  const graphServer = fctEndpoints.find(endpoint =>
    queryServerUrl && graphServerUrlMatches(endpoint.url, queryServerUrl, endpoint.schemeInferred)
  );
  const graphServerUrl = graphServer?.url;
  // The endpoint object receives the software/version probe before BIF
  // enumeration finishes; persisted catalog metadata is the hydration fallback.
  const serverSoftware = graphServer?.software ?? graphServer?.metadata?.software ?? null;
  const serverSoftwareLoading = Boolean(graphServer && !serverSoftware && graphServer.metadataStatus === "loading");
  const serverSoftwareError = graphServer && !serverSoftware && graphServer.metadataStatus === "failed"
    ? graphServer.metadataError || "Graph Server software identification failed."
    : graphServer && !serverSoftware && graphServer.metadataStatus === "cancelled"
      ? "Graph Server software identification was cancelled."
      : "";
  const supportedRadixConversions = useMemo(
    () => supportedRadixConversionsForServer(serverSoftware?.product ?? "", serverSoftware?.version ?? ""),
    [serverSoftware?.product, serverSoftware?.version],
  );
  const availableFunctionCatalog = useMemo(
    () => DERIVED_FUNCTION_CATALOG.filter(spec =>
      spec.id !== "toRadix" || Object.values(supportedRadixConversions).some(targets => targets.length > 0)
    ),
    [supportedRadixConversions],
  );


  const [open,setOpen]=useState(false),[name,setName]=useState("");
  const [nameTouched,setNameTouched]=useState(false);

  const graphServerLine = graphServer
    ? `Graph server: ${graphServer.label}${graphServer.group ? ` (${graphServer.group})` : ""} | ${serverSoftware?.product ?? "Metadata pending"}${serverSoftware?.version ? ` (${serverSoftware.version})` : ""}`
    : "";

type DerivedPassMode = "functions" | "strings" | "expression" | "switch" | "bif";

const [mode,setMode]=useState<DerivedPassMode | "pipeline" | "regex">("functions");
const [regexPattern,setRegexPattern]=useState("");
const [regexCapture,setRegexCapture]=useState("1");
const [regexSplitPattern,setRegexSplitPattern]=useState("");
const [regexSourcePredicate,setRegexSourcePredicate]=useState("");
const [advancedSparql,setAdvancedSparql]=useState(false);
const [sparqlBlock,setSparqlBlock]=useState("");
const [bifSearch,setBifSearch]=useState("");
const [bifStage,setBifStage]=useState<DerivedBifStage|null>(null);
const [refreshingBif,setRefreshingBif]=useState(false);
const [bifRefreshError,setBifRefreshError]=useState("");
const [bifProbeRequested,setBifProbeRequested]=useState(false);
const [bifProgress,setBifProgress]=useState<(BifCatalogProgress & {endpoint:string})|null>(null);
const bifController=useRef<AbortController|null>(null);
const activeBifProgress = graphServerUrl && bifProgress?.endpoint === graphServerUrl ? bifProgress : null;
const bifCatalog: BifFunctionMetadata[] = !bifProbeRequested ? [] : (activeBifProgress
  ? activeBifProgress.functions
  : graphServer?.metadata?.bif.complete ? graphServer.metadata.bif.functions : [])
  .filter(item=>item.maxArgCount!==0);
const selectedBif = bifCatalog.find(item => item.canonicalName === bifStage?.canonicalName);
const matchingBifs = bifCatalog.filter(item => item.canonicalName.toLowerCase().includes(bifSearch.trim().toLowerCase()));
useEffect(() => {
  bifController.current?.abort();
  bifController.current = null;
  setBifProbeRequested(false);
  setBifProgress(null);
  setBifRefreshError("");
  setRefreshingBif(false);
  return () => bifController.current?.abort();
}, [graphServerUrl]);

const probeBifs = () => {
  if (!graphServerUrl || refreshingBif) return;
  bifController.current?.abort();
  const controller = new AbortController();
  bifController.current = controller;
  setBifProbeRequested(true);
  setRefreshingBif(true);
  setBifProgress(null);
  setBifRefreshError("");
  void loadGraphServerBifCatalog(graphServerUrl, {
    signal: controller.signal,
    scope,
    onProgress: progress => {
      if (!controller.signal.aborted) setBifProgress({...progress,endpoint:graphServerUrl});
    },
    onBatchError: failure => {
      if (!controller.signal.aborted) setBifRefreshError(`BIF ${failure.phase} batch ${failure.start}–${failure.end}: ${failure.error instanceof Error ? failure.error.message : String(failure.error)}`);
    },
  }).then(progress => {
    if (controller.signal.aborted) return;
    setBifProgress({...progress,endpoint:graphServerUrl});
    setRefreshingBif(false);
  }).catch(error => {
    if (controller.signal.aborted) return;
    setBifRefreshError(error instanceof Error ? error.message : String(error));
    setBifProbeRequested(false);
    setRefreshingBif(false);
  });
};

useEffect(() => {
  const onProgress = (event: Event) => {
    const detail = (event as CustomEvent<BifCatalogProgress & {endpoint?:string}>).detail;
    if (!graphServerUrl || detail?.endpoint !== graphServerUrl) return;
    setBifProgress({...detail,endpoint:graphServerUrl});
  };
  const onComplete = (event: Event) => {
    const detail = (event as CustomEvent<{endpoint?:string;success?:boolean;error?:string}>).detail;
    if (!graphServerUrl || detail?.endpoint !== graphServerUrl) return;
    setRefreshingBif(false);
    if (!detail.success) setBifRefreshError(detail.error || "Graph Server metadata refresh failed. Successful batches remain available.");
    else { setBifRefreshError(""); setBifProgress(null); }
  };
  window.addEventListener("maestro:graph-server-metadata-refresh-progress", onProgress);
  window.addEventListener("maestro:graph-server-metadata-refresh-complete", onComplete);
  return () => {
    window.removeEventListener("maestro:graph-server-metadata-refresh-progress", onProgress);
    window.removeEventListener("maestro:graph-server-metadata-refresh-complete", onComplete);
  };
}, [graphServer?.url]);

const [pipeline,setPipeline]=useState<DerivedPassMode[]>([]);
const [switchCases,setSwitchCases]=useState<(DerivedSwitchCase & {id:string})[]>([]);
const [switchElse,setSwitchElse]=useState("");
const switchCaseCounter=useRef(0);
const [nextPipelineMode,setNextPipelineMode]=useState<DerivedPassMode>("functions");
  const [expression,setExpression]=useState(""),[error,setError]=useState("");
  const [textSteps,setTextSteps]=useState<DerivedTextStep[]>([]);
const [nextTextOperation,setNextTextOperation]=useState<DerivedTextOperation>("replace");
const textStepCounter=useRef(0);
  const sourceLabel=source.attributes.label||toLabel(source.attributes.iri||source.id);
  const references:{id:string;label:string;kind:string}[]=[{id:tree.attributes.id,label:"Root",kind:"Node binding"}];
  function collect(nodes:FctQueryNode[],owner:string){for(const n of nodes){
    const relationship=n.name==="property"||n.name==="property-of";
    const binding=relationship?n.id:owner;
    if(relationship&&n.id!==editNode?.id)references.push({id:n.id,label:n.attributes.label||toLabel(n.attributes.iri||n.id),kind:"Node binding"});
    if(n.name==="value"&&(n.attributes.from||n.attributes.fromView)&&binding!==editNode?.id)references.push({id:binding,label:`${n.attributes.from?"from":"fromView"} ${n.attributes.from||n.attributes.fromView} (bound ?${binding})`,kind:n.attributes.from?"from":"fromView"});
    collect(n.children,binding);
  }}
  collect(tree.children,tree.attributes.id);

  const [steps,setSteps]=useState<DerivedFunctionStep[]>([]),[nextFunction,setNextFunction]=useState("abs"),[catalogSearch,setCatalogSearch]=useState("");

  // Once endpoint capabilities arrive, persist the displayed radix defaults
  // into the step itself. Otherwise the selects can show a valid fallback while
  // the generated expression still uses stale decimal/base32 values.
  useEffect(() => {
    const availableSources = DERIVED_RADIX_OPTIONS
      .map(option => option.value)
      .filter(radix => (supportedRadixConversions[radix]?.length ?? 0) > 0);

    if (!availableSources.length) {
      if (serverSoftware) {
        setSteps(current => current.filter(step => step.functionId !== "toRadix"));
      }
      return;
    }

    setSteps(current => {
      let changed = false;
      const next = current.map(step => {
        if (step.functionId !== "toRadix") return step;

        const source = availableSources.includes(step.srcRadix ?? "decimal")
          ? (step.srcRadix ?? "decimal")
          : availableSources[0];
        const targets = supportedRadixConversions[source] ?? [];
        if (!targets.length) return step;

        const target = targets.includes(step.tarRadix as DerivedRadix)
          ? step.tarRadix as DerivedRadix
          : targets[0];

        if (step.srcRadix === source && step.tarRadix === target) return step;
        changed = true;
        return { ...step, srcRadix: source, tarRadix: target };
      });

      return changed ? next : current;
    });
  }, [supportedRadixConversions, serverSoftware]);
  const [preview,setPreview]=useState<{input:string;inputType:string;output:string;outputType:string;error:string;formula:string;operands?:{id:string;value:string;datatype:string}[]}|null>(null);
  const [previewBusy,setPreviewBusy]=useState(false);
  const previewController=useRef<AbortController|null>(null);
  const stepCounter=useRef(0);
  const selectedFunction=availableFunctionCatalog.find(spec=>spec.id===nextFunction);



const virtuosoBifSupported = /virtuoso/i.test(serverSoftware?.product ?? "");
const pipelineModes: { value: DerivedPassMode; label: string }[] = [
  { value: "functions", label: "Math" },
  { value: "strings", label: "Text" },
  { value: "expression", label: "SPARQL" },
  { value: "switch", label: "Switch" },
  ...(virtuosoBifSupported ? [{ value: "bif" as const, label: "BIF" }] : []),
];

const availablePipelineModes = pipelineModes.filter(
  item => !pipeline.includes(item.value)
);

const addPipelinePass = () => {
  if (pipeline.length >= 5 || pipeline.includes(nextPipelineMode)) return;

  setPipeline(current => [...current, nextPipelineMode]);

  const nextAvailable = pipelineModes.find(
    item => !pipeline.includes(item.value) && item.value !== nextPipelineMode
  );

  if (nextAvailable) setNextPipelineMode(nextAvailable.value);
};

const removePipelinePass = (pass: DerivedPassMode) => {
  const remaining = pipeline.filter(item => item !== pass);

  setPipeline(remaining);

  const nextAvailable = pipelineModes.find(
    item => !remaining.includes(item.value)
  );

  if (nextAvailable) setNextPipelineMode(nextAvailable.value);
};





const textExpression=(()=>{
  if(!textSteps.length)return "";
  try{
    return buildDerivedTextChain(source.id,textSteps);
  }catch(problem){
    return `ERROR: ${problem instanceof Error?problem.message:String(problem)}`;
  }
})();

const buildPipelinePass = (
  pass: DerivedPassMode,
  inputExpression: string,
): string => {
  switch (pass) {
    case "functions":
      return steps.length
        ? buildDerivedFunctionChain(source.id, steps, inputExpression, supportedRadixConversions)
        : inputExpression;

    case "strings":
      return textSteps.length
        ? buildDerivedTextChain(source.id, textSteps, inputExpression)
        : inputExpression;

    case "expression":
      return expression.trim()
        ? expression.replaceAll("{{input}}", `(${inputExpression})`)
        : inputExpression;

    case "switch":
      return switchCases.length && switchElse.trim() ? buildDerivedSwitchExpression(inputExpression, switchCases, switchElse) : inputExpression;

    case "bif":
      return bifStage && selectedBif
        ? buildBifFunctionExpression(selectedBif, bifStage, inputExpression)
        : inputExpression;
  }
};

const pipelineExpression = (() => {
  try {
    return pipeline.reduce(
      (input, pass) => buildPipelinePass(pass, input),
      `?${source.id}`,
    );
  } catch (problem) {
    return `ERROR: ${problem instanceof Error ? problem.message : String(problem)}`;
  }
})();

const previewInputExpression = (() => {
  try {
    return derivedPipelineInputExpression(
      source.id,
      pipeline,
      mode === "pipeline" || mode === "regex" ? null : mode,
      buildPipelinePass,
    );
  } catch (problem) {
    return `ERROR: ${problem instanceof Error ? problem.message : String(problem)}`;
  }
})();

const expressionText = mode === "regex"
  ? `?${source.id}`
  : mode === "expression" && advancedSparql
    ? sparqlBlock
    : mode === "pipeline"
      ? pipelineExpression
      : buildPipelinePass(mode, previewInputExpression);







  useEffect(()=>{previewController.current?.abort();previewController.current=null;setPreview(null);setPreviewBusy(false);},[source.id,expressionText,tree,mode,JSON.stringify(pageTerms)]);
  useEffect(()=>()=>previewController.current?.abort(),[]);
  const addFunction=()=>{
    const spec=availableFunctionCatalog.find(item=>item.id===nextFunction);
    if(!spec)return;
    if(steps.length>=32){setError("Maximum 32 chained functions.");return;}
    setSteps(current=>[...current,{
  id:String(++stepCounter.current),
  functionId:spec.id,
  parameter:spec.parameter?.defaultValue??"",
  ...(spec.id==="toRadix"?{srcRadix:"decimal" as DerivedRadix,tarRadix:"base32" as DerivedRadix}:{}),
}]);
    setError("");
  };
  const moveStep=(index:number,shift:number)=>setSteps(current=>{
    const next=[...current],other=index+shift;
    if(other<0||other>=next.length)return current;
    [next[index],next[other]]=[next[other],next[index]];
    return next;
  });

    const addTextOperation=()=>{
    const spec=DERIVED_TEXT_CATALOG.find(item=>item.id===nextTextOperation);
    if(!spec)return;
    if(textSteps.length>=32){
      setError("Maximum 32 chained text operations.");
      return;
    }
    setTextSteps(current=>[...current,{
      id:String(++textStepCounter.current),
      operation:spec.id,
pattern: "",
replacement: "",
flags: "",
start: "1",
length: "1",
    }]);
    setError("");
  };

  const moveTextStep=(index:number,shift:number)=>setTextSteps(current=>{
    const next=[...current],other=index+shift;
    if(other<0||other>=next.length)return current;
    [next[index],next[other]]=[next[other],next[index]];
    return next;
  });


  const apply=(goToParent: boolean)=>{
    try{
      if(!name.trim())throw new Error("Facet name is required.");
      if(mode==="pipeline"&&!pipeline.length)throw new Error("Add at least one pipeline pass.");
      if(mode==="regex" && (!editNode || !["regex","split"].includes(editNode.attributes.derive??""))) throw new Error("Regex editing requires a regex-derived facet.");
      if(mode==="functions"&&!steps.length)throw new Error("Add at least one function.");
      if(mode==="strings"&&!textSteps.length)throw new Error("Add at least one text operation.");
      if(mode==="expression"&&advancedSparql&&!sparqlBlock.trim())throw new Error("Enter a SPARQL Block.");
      if(mode==="expression"&&!advancedSparql&&!expression.trim())throw new Error("Enter a SPARQL expression.");
      if(mode==="bif"&&!pipeline.includes("bif"))throw new Error("Add a BIF pass in Pipeline before configuring this tab.");
      if((mode==="switch"||pipeline.includes("switch"))&&(!switchCases.length||!switchElse.trim()))throw new Error("Add at least one Switch case and an ELSE output.");
      if(pipeline.includes("bif")&&(!bifStage||!selectedBif))throw new Error("Select a BIF function from the active Graph Server catalog.");
      if(expressionText.startsWith("ERROR:"))throw new Error(expressionText.slice(6).trim());
      if(mode!=="regex"&&!expressionText.trim())throw new Error(
  mode==="functions"
    ? "Add at least one function."
    : mode==="strings"
      ? "Add at least one text operation."
      : "Enter a SPARQL expression."
);
      const effectivePipeline=mode==="switch"&&!pipeline.includes("switch")?[...pipeline,"switch" as const]:pipeline;
      const metadata=effectivePipeline.length
        ? JSON.stringify({kind:"pipeline",passes:effectivePipeline,bifStage,mathSteps:steps.map(({functionId,parameter,srcRadix,tarRadix})=>({functionId,parameter,...(functionId==="toRadix"?{srcRadix,tarRadix}:{})})),textSteps,switchCases:switchCases.map(({operator,value,output})=>({operator,value,output})),switchElse})
        : mode==="functions"
          ? JSON.stringify(steps.map(({functionId,parameter,srcRadix,tarRadix})=>({functionId,parameter,...(functionId==="toRadix"?{srcRadix,tarRadix}:{})})))
          : mode==="strings"
            ? JSON.stringify(textSteps.map(({operation,pattern,replacement,flags,start,length})=>({operation,pattern,replacement,flags,start,length})))
            : undefined;
      const derivedMode = mode==="expression" && advancedSparql ? "sparql-block" : mode==="functions"&&!pipeline.includes("bif")?"function":"inline";
      const structured=mode==="regex" && editNode
        ? editRegexDerivedFacet(tree,editNode.id,name.trim(),editNode.attributes.derive==="split"?"split":"regex",regexPattern,regexCapture,regexSplitPattern,regexSourcePredicate)
        : editNode
          ? editInlineDerivedFacet(tree,editNode.id,name.trim(),expressionText,derivedMode,metadata)
          : spawnInlineDerivedFacet(tree,source.id,name.trim(),expressionText,derivedMode,metadata);

const next = goToParent
  ? moveDerivedFacetViewToParent(structured, source.id)
  : structured;
      // Compile against the current graph before committing an invalid or forward reference.
      compileFctScopeToSparql(serializeFctQuery(next));
      replaceTree(next);
      setError("");setOpen(false);setName("");setExpression("");setSteps([]);setSwitchCases([]);setSwitchElse("");setPreview(null);
    }catch(problem){setError(problem instanceof Error?problem.message:String(problem));}
  };

  const requestPreview=()=>{
    previewController.current?.abort();
    const controller=new AbortController();previewController.current=controller;
    setPreviewBusy(true);setError("");setPreview(null);
    const currentFormula=expressionText;
    void coordinator.execute(scope,async signal=>{
      if(!currentFormula || currentFormula.startsWith("ERROR:"))throw new Error("Complete the expression before Preview.");
      // Read one *actual Results-page* value through the existing authoritative
      // FCT observation compiler. No relocated VIEW, synthetic sample, or
      // unscoped property scan is allowed.
      if(!pageTerms.length)throw new Error("The current Results page has no resources to sample.");
      const xml=serializeFctQuery(tree);
      const previewBifNames = bifCatalog.flatMap(item => [item.canonicalName, ...item.aliases.map(alias => alias.value)]);
      const sampleQuery=compileFctAnalysisObservations(xml,source.id,pageTerms,advancedSparql?undefined:currentFormula,previewInputExpression,previewBifNames,advancedSparql?currentFormula:undefined,advancedSparql?editNode?.id:undefined);
      const sampleResponse=await maestroQueryFetch("/proxy/api/sparql",{method:"POST",signal,cache:"no-store",
        headers:{"Content-Type":"application/json","x-maestro-view-tab":scope.tab,"x-maestro-view-ribbon":scope.ribbon,
          ...proxyDebugHeaders("derived-function-sample","DerivedFunctionSample")},
        body:JSON.stringify({addr:tree.attributes.addr,query:sampleQuery})});
      const sampleBody=await sampleResponse.text();signal.throwIfAborted();
      if(!sampleResponse.ok)throw new Error(`Scoped FCT sample HTTP ${sampleResponse.status}: ${sampleBody.slice(0,1200)}`);
      const payload=JSON.parse(sampleBody) as SparqlJsonResults & {error?:string;incomplete?:boolean};
      if(payload.error)throw new Error(payload.error);
      if(payload.incomplete||sampleResponse.headers.get("X-Maestro-Incomplete")==="true")throw new Error("Scoped FCT sample was incomplete.");
      const sampleRow=payload.results?.bindings?.find(row=>Boolean(row.previewInput&&row.previewOutput));
      const input=sampleRow?.previewInput,output=sampleRow?.previewOutput;
      if(!input||!output)throw new Error("No jointly bound, successfully evaluated pipeline input and output were returned on the current Results page.");
      return {input:input.value,inputType:input.datatype||(input.type==="uri"?"URI":"literal"),output:output.value,
        outputType:output.datatype||(output.type==="uri"?"URI":"literal"),error:"",formula:currentFormula,
        operands:(payload.head?.vars ?? Object.keys(sampleRow ?? {})).filter(key=>key.startsWith("previewOperand_")).map(key=>{const term=sampleRow?.[key];return {id:key.slice("previewOperand_".length),value:term?.value ?? "Unbound",datatype:term ? term.datatype||(term.type==="uri"?"URI":term["xml:lang"]?`literal@${term["xml:lang"]}`:"literal") : "unbound"};})};
    },controller.signal,generation).then(result=>{
      if(!controller.signal.aborted&&previewController.current===controller)setPreview(result);
    }).catch(problem=>{
      if(!controller.signal.aborted&&previewController.current===controller)setPreview({input:"",inputType:"",output:"",outputType:"",
        error:problem instanceof Error?problem.message:String(problem),formula:currentFormula});
    }).finally(()=>{
      if(previewController.current===controller){setPreviewBusy(false);previewController.current=null;}
    });
  };
const openEditor=()=>{
  setTextSteps([]);
  textStepCounter.current=0;
  setPipeline([]);
  setSwitchCases([]);setSwitchElse("");switchCaseCounter.current=0;
  setBifStage(null);
  setBifSearch("");
  setError("");
  setName(editNode?.attributes.label??"");
  setNameTouched(false);
  setRegexPattern(editNode?.attributes.pattern??"");
  setRegexCapture(editNode?.attributes.capture??"1");
  setRegexSplitPattern(editNode?.attributes.splitPattern??"");
  setRegexSourcePredicate(editNode?.attributes.sourceValuePredicate??"");
  setExpression(editNode?.attributes.derive==="sparql-block"?"":editNode?.attributes.expression??"");
  setSparqlBlock(editNode?.attributes.derive==="sparql-block"?(editNode.attributes.expression??""):"");
  setAdvancedSparql(editNode?.attributes.derive==="sparql-block");
  setSteps([]);
  stepCounter.current=0;
  setMode(editNode && ["regex","split"].includes(editNode.attributes.derive??"") ? "regex" : editNode?"expression":"functions");

  if(editNode?.attributes.functionChain){
    try{
      const saved=JSON.parse(editNode.attributes.functionChain);

      if(saved && !Array.isArray(saved) && saved.kind==="pipeline" &&
        Array.isArray(saved.passes) && saved.passes.every((pass:string)=>pipelineModes.some(item=>item.value===pass)) &&
        saved.passes.length<=5 &&
        (!saved.bifStage || (typeof saved.bifStage.canonicalName==="string" && Array.isArray(saved.bifStage.arguments) && saved.bifStage.arguments.every((value:unknown)=>typeof value==="string")))) {
        setPipeline(saved.passes);
        if(saved.bifStage)setBifStage(saved.bifStage);
        if(Array.isArray(saved.mathSteps))setSteps(saved.mathSteps.map((step:{functionId:string;parameter:string;srcRadix?:DerivedRadix;tarRadix?:DerivedRadix},index:number)=>({...step,id:String(index+1)})));
        if(Array.isArray(saved.textSteps))setTextSteps(saved.textSteps.map((step:DerivedTextStep,index:number)=>({...step,id:String(index+1)})));
        if(Array.isArray(saved.switchCases))setSwitchCases(saved.switchCases.map((item:DerivedSwitchCase,index:number)=>({...item,id:String(index+1)})));
        if(typeof saved.switchElse==="string")setSwitchElse(saved.switchElse);
        setMode("pipeline");
      } else if (
        Array.isArray(saved) && editNode.attributes.derive==="function" &&
        saved.every(step=>step && typeof step.functionId==="string" && typeof step.parameter==="string" &&
          DERIVED_FUNCTION_CATALOG.some(fn=>fn.id===step.functionId))
      ) {
        setSteps(saved.map((step:{functionId:string;parameter:string;srcRadix?:DerivedRadix;tarRadix?:DerivedRadix},index:number)=>({
          ...step,id:String(index+1),
          ...(step.functionId==="toRadix"?{srcRadix:step.srcRadix??"decimal",tarRadix:step.tarRadix??"base32"}:{})
        })));
        setMode("functions");
      }

      // Restore an existing Math function chain.
      if(
        Array.isArray(saved) &&
        editNode.attributes.derive==="function" &&
        saved.every(step=>
          step &&
          typeof step.functionId==="string" &&
          typeof step.parameter==="string" &&
          DERIVED_FUNCTION_CATALOG.some(fn=>fn.id===step.functionId)
        )
      ){
        setSteps(saved.map((step:{
  functionId:string;
  parameter:string;
  srcRadix?:DerivedRadix;
  tarRadix?:DerivedRadix;
})=>({
  ...step,
  ...(step.functionId==="toRadix"?{
    srcRadix:step.srcRadix??"decimal",
    tarRadix:step.tarRadix??"base32",
  }:{}),
  id:String(++stepCounter.current),
})));
        setMode("functions");

      // Restore a new multi-operation Text chain.
      }else if(
        Array.isArray(saved) &&
        saved.length>0 &&
        editNode.attributes.derive==="inline" &&
        saved.every(step=>
          step &&
          typeof step.operation==="string" &&
          DERIVED_TEXT_CATALOG.some(item=>item.id===step.operation) &&
          typeof step.pattern==="string" &&
          typeof step.replacement==="string" &&
          typeof step.flags==="string" &&
typeof step.start === "string" &&
typeof step.length === "string"
        )
      ){
        setTextSteps(saved.map((step:{
          operation:DerivedTextOperation;
          pattern:string;
          replacement:string;
          flags:string;
		  start:string;
		  length:string;
        })=>({
          ...step,
          id:String(++textStepCounter.current),
        })));
        setMode("strings");

      }
    }catch{
      // Preserve the existing expression as editable text.
    }
  }

  setOpen(true);
};

  return <>
    <Tooltip>
      <TooltipTrigger render={completeFacetButton(facetButtonFactory(
        editNode
          ? <Pencil className="size-4" aria-hidden="true" />
          : <SquareFunction className="size-4" aria-hidden="true" />
      ), {
        type: "button",
        "aria-label": editNode
          ? `Edit derived facet ${editNode.attributes.label || editNode.id}`
          : `Derive a function from ${sourceLabel}`,
        onClick: openEditor,
        className: "focus-visible:ring-2 focus-visible:ring-ring",
      })} />
      <TooltipContent>
        {editNode ? "Edit derived facet" : "Derive… (Functions or SPARQL expression)"}
      </TooltipContent>
    </Tooltip>

    <Dialog
      open={open}
      onOpenChange={value => {
        setOpen(value);
        if (!value) {
          previewController.current?.abort();
          setPreviewBusy(false);
        }
      }}
    >
      <DialogContent
  aria-label={`Derive from ${sourceLabel}`}
  className="flex h-[82dvh] max-h-[90dvh] w-full min-w-0 max-w-5xl flex-col overflow-hidden p-4"
>
  <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col space-y-3 overflow-hidden pr-1">
        <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col space-y-3 overflow-y-auto overflow-x-hidden pr-1">
          <div className="space-y-2">
            <DialogTitle>Derive from {sourceLabel}</DialogTitle>

            {graphServer && (
              <div className="flex min-w-0 items-center gap-2 rounded border px-2 py-1">
                <div className="min-w-0 flex-1 text-[11px] leading-tight text-muted-foreground">
                  <div className="truncate">
                    Graph server: {graphServer.label}
                    {graphServer.group ? ` (${graphServer.group})` : ""}
                  </div>
                  <div className="truncate">
                    {serverSoftware?.product ?? (serverSoftwareLoading ? "Identifying server…" : "Not identified")}
                    {serverSoftware?.version ? ` (${serverSoftware.version})` : ""}
                  </div>
                </div>
                {serverSoftwareLoading && <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label="Checking graph server through proxy"/>}

                <div className="[&>button]:inline-flex [&>button]:h-7 [&>button]:items-center [&>button]:gap-1 [&>button]:rounded [&>button]:border [&>button]:border-input [&>button]:bg-background [&>button]:px-2.5 [&>button]:text-xs [&>button]:hover:bg-accent [&>button]:focus-visible:outline-none [&>button]:focus-visible:ring-2 [&>button]:focus-visible:ring-ring">
                  <CopyGraphServerButton text={graphServerLine} disabled={!serverSoftware?.product}/>
                </div>
              </div>
            )}

            {serverSoftwareError && <ErrorDetails prefix="Graph server identification" error={serverSoftwareError} />}

            <p className="text-xs text-muted-foreground">
              Source: {sourceLabel} ({source.attributes.iri || `?${source.id}`}) · ?{source.id}
            </p>
          </div>

          <Label className="block space-y-1 text-sm">
            Facet name
            <Input
              className="w-full "
              required
              aria-required="true"
              aria-invalid={nameTouched && !name.trim()}
              maxLength={120}
              value={name}
              onChange={event => setName(event.target.value)}
              onBlur={() => setNameTouched(true)}
              placeholder="e.g. Population Density"
            />
          </Label>

          <Tabs
            className="flex min-h-0 min-w-0 w-full max-w-full flex-1 flex-col"
            value={mode}
            onValueChange={value => {
              if (
  value === "functions" ||
  value === "strings" ||
  value === "expression" ||
  value === "regex" ||
  (value === "bif" && virtuosoBifSupported) ||
  value === "switch" ||
  value === "pipeline"
) {
  setMode(value);
}
            }}
          >
            <TabsList>
              {editNode && ["regex","split"].includes(editNode.attributes.derive??"") && <TabsTrigger value="regex">Regex</TabsTrigger>}
              <TabsTrigger value="functions">Math</TabsTrigger>
              <TabsTrigger value="strings">Text</TabsTrigger>
              <TabsTrigger value="expression">SPARQL</TabsTrigger>
              <TabsTrigger value="switch">Switch</TabsTrigger>
              {virtuosoBifSupported && <TabsTrigger value="bif">BIF</TabsTrigger>}
			  <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
            </TabsList>


<TabsContent value="regex" className="min-h-0 min-w-0 flex-1 overflow-y-auto space-y-3 px-1 py-2"><div className="space-y-3 rounded border p-3 text-sm">{editNode?.attributes.derive==="split" ? <Label className="block space-y-1 text-xs">Split pattern<Input value={regexSplitPattern} onChange={event=>setRegexSplitPattern(event.target.value)} className="font-mono text-xs"/></Label> : <><Label className="block space-y-1 text-xs">Regular expression pattern<Textarea value={regexPattern} onChange={event=>setRegexPattern(event.target.value)} rows={4} className="font-mono text-xs"/></Label><Label className="block space-y-1 text-xs">Capture group<Input value={regexCapture} onChange={event=>setRegexCapture(event.target.value)} className="font-mono text-xs"/></Label></>}<Label className="block space-y-1 text-xs">Source value predicate (optional)<Input value={regexSourcePredicate} onChange={event=>setRegexSourcePredicate(event.target.value)} className="font-mono text-xs"/></Label></div></TabsContent>
<TabsContent value="functions" className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden space-y-3 px-1 py-2">
  <div className="min-w-0 space-y-3 rounded border p-3 text-sm">
    <div className="text-xs text-muted-foreground">
      Mathematical functions shared by function-plot and SPARQL/Virtuoso.
      Parameters can use numeric literals or bound Query Tree IDs.
      Existing from/fromView constraints retain their FCT scope.
      Preview uses one joint solution.
    </div>

    <Input
      aria-label="Search mathematical functions"
      value={catalogSearch}
      onChange={event => {
        const next = event.target.value;
        setCatalogSearch(next);

        const found = DERIVED_FUNCTION_CATALOG.find(spec =>
          [spec.label, spec.id, spec.notation, spec.description]
            .join(" ")
            .toLowerCase()
            .includes(next.trim().toLowerCase())
        );

        setNextFunction(found?.id ?? "");
      }}
      className="w-full "
      placeholder="Search functions…"
    />

    <div className="flex flex-wrap items-center gap-2">
      <StyledSelect
        aria-label="Function catalogue"
        value={nextFunction}
        onChange={event => setNextFunction(event.target.value)}
        className="min-w-[180px] flex-1"
      >
        {!availableFunctionCatalog.some(spec =>
          [spec.label, spec.id, spec.notation, spec.description]
            .join(" ")
            .toLowerCase()
            .includes(catalogSearch.trim().toLowerCase())
        ) && (
          <option value="" disabled>
            No matching functions
          </option>
        )}

        {DERIVED_FUNCTION_GROUPS.map(group => (
          <optgroup key={group} label={group}>
            {availableFunctionCatalog
              .filter(spec =>
                spec.group === group &&
                [spec.label, spec.id, spec.notation, spec.description]
                  .join(" ")
                  .toLowerCase()
                  .includes(catalogSearch.trim().toLowerCase())
              )
              .map(spec => (
                <option key={spec.id} value={spec.id}>
                  {spec.label} · {spec.notation}
                </option>
              ))}
          </optgroup>
        ))}
      </StyledSelect>

      <Button variant="outline"
        type="button"
        size="sm"
        disabled={
          !selectedFunction ||
          !availableFunctionCatalog.some(spec =>
            spec.id === nextFunction &&
            [spec.label, spec.id, spec.notation, spec.description]
              .join(" ")
              .toLowerCase()
              .includes(catalogSearch.trim().toLowerCase())
          )
        }
        onClick={addFunction}
      >
        <Plus className="mr-1 size-4" aria-hidden="true"/> Add
      </Button>
    </div>

    <ol className="space-y-1" aria-label="Function chain (inner to outer)">
      {steps.map((step, index) => {
        const spec = availableFunctionCatalog.find(item => item.id === step.functionId);

        return (
          <li key={step.id} className="flex flex-wrap items-center gap-2 rounded border px-2 py-1.5">
            <span className="w-7 text-xs tabular-nums text-muted-foreground">
              {index + 1}.
            </span>

            <StyledSelect
              aria-label={`Function ${index + 1}`}
              className="min-w-[165px] flex-1"
              value={step.functionId}
              onChange={event => setSteps(current =>
                current.map(item =>
                  item.id === step.id
                    ? {
                        ...item,
                        functionId: event.target.value,
                        parameter: availableFunctionCatalog.find(fn =>
                          fn.id === event.target.value
                        )?.parameter?.defaultValue ?? "",
                        ...(event.target.value === "toRadix"
                          ? {
                              srcRadix: item.srcRadix ?? "decimal",
                              tarRadix: item.tarRadix ?? "base32",
                            }
                          : {}),
                      }
                    : item
                )
              )}
            >
              {DERIVED_FUNCTION_GROUPS.map(group => (
                <optgroup key={group} label={group}>
                  {availableFunctionCatalog
                    .filter(item => item.group === group)
                    .map(item => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </StyledSelect>

            {step.functionId === "toRadix" && (() => {
              const availableSources = DERIVED_RADIX_OPTIONS.filter(option =>
                (supportedRadixConversions[option.value]?.length ?? 0) > 0
              );

              const requestedSource = step.srcRadix ?? "decimal";

              const source = availableSources.some(
                option => option.value === requestedSource
              )
                ? requestedSource
                : availableSources[0]?.value ?? requestedSource;

              const targets = supportedRadixConversions[source] ?? [];

              const target = targets.includes(step.tarRadix as DerivedRadix)
                ? step.tarRadix ?? targets[0] ?? ""
                : targets[0] ?? "";

              return (
                <div className="flex flex-wrap items-center gap-2">
                  {serverSoftwareLoading && (
                    <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                      Checking server radix support…
                    </span>
                  )}
                  <span className="text-xs font-medium text-muted-foreground">From</span>
                  <StyledSelect
                    aria-label={`Source radix ${index + 1}`}
                    
                    value={source}
                    disabled={serverSoftwareLoading || availableSources.length === 0}
                    title="Choose the input representation (Binary means octets)"
                    onChange={event => {
                      const nextSource = event.target.value as DerivedRadix;
                      const nextTargets = supportedRadixConversions[nextSource] ?? [];

                      setSteps(current => current.map(item =>
                        item.id === step.id
                          ? {
                              ...item,
                              srcRadix: nextSource,
                              tarRadix: nextTargets.includes(item.tarRadix as DerivedRadix)
                                ? item.tarRadix ?? nextTargets[0] ?? ""
                                : nextTargets[0] ?? "",
                            }
                          : item
                      ));
                    }}
                  >
                    {availableSources.map(option => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </StyledSelect>

                  <ArrowRight className="size-3.5" aria-hidden="true"/>
                  <span className="text-xs font-medium text-muted-foreground">To</span>

                  <StyledSelect
                    aria-label={`Target radix ${index + 1}`}
                    
                    value={target ?? ""}
                    disabled={serverSoftwareLoading || targets.length === 0}
                    title="Choose the output representation"
                    onChange={event => setSteps(current => current.map(item =>
                      item.id === step.id
                        ? { ...item, tarRadix: event.target.value as DerivedRadix }
                        : item
                    ))}
                  >
                    {!targets.length && (
                      <option value="">No supported targets</option>
                    )}
                    {DERIVED_RADIX_OPTIONS
                      .filter(option => targets.includes(option.value))
                      .map(option => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                  </StyledSelect>
                </div>
              );
            })()}

            {spec?.parameter && (
              <>
                <Input
                  aria-label={`${spec.label}: ${spec.parameter.label}`}
                  title={spec.parameter.label}
                  className="w-24  font-mono text-xs"
                  value={step.parameter}
                  onChange={event => setSteps(current =>
                    current.map(item =>
                      item.id === step.id
                        ? { ...item, parameter: event.target.value }
                        : item
                    )
                  )}
                />

                <StyledSelect
                  aria-label={`Input binding ${index + 1}`}
                  className="max-w-44"
                  value={step.parameter.startsWith("?") ? step.parameter : ""}
                  onChange={event => setSteps(current =>
                    current.map(item =>
                      item.id === step.id
                        ? {
                            ...item,
                            parameter: event.target.value || spec.parameter!.defaultValue
                          }
                        : item
                    )
                  )}
                >
                  <option value="">Numeric literal</option>
                  {references.map((ref, i) => (
                    <option key={`${ref.id}-${i}`} value={`?${ref.id}`}>
                      {ref.kind}: {ref.label} · ?{ref.id}
                    </option>
                  ))}
                </StyledSelect>
              </>
            )}

            <Button variant="outline"
              type="button"
              aria-label={`Move function ${index + 1} inward`}
              disabled={index === 0}
              size="icon"
              onClick={() => moveStep(index, -1)}
            >
              <ArrowUp className="size-4" aria-hidden="true"/>
            </Button>

            <Button variant="outline"
              type="button"
              aria-label={`Move function ${index + 1} outward`}
              disabled={index === steps.length - 1}
              size="icon"
              onClick={() => moveStep(index, 1)}
            >
              <ArrowDown className="size-4" aria-hidden="true"/>
            </Button>

            <Button variant="outline"
              type="button"
              aria-label={`Remove function ${index + 1}`}
              size="sm"
              onClick={() => setSteps(current =>
                current.filter(item => item.id !== step.id)
              )}
            >
              <Trash2 className="mr-1 size-4" aria-hidden="true"/> Remove
            </Button>
          </li>
        );
      })}

      {!steps.length && (
        <li className="text-xs text-muted-foreground">
          Choose a function and click Add. Each subsequent function wraps the preceding output.
        </li>
      )}
    </ol>
  </div>

  <div className="space-y-2">
    <Label htmlFor="math-sparql-output">SPARQL output</Label>
    <Textarea
      id="math-sparql-output"
      value={
        steps.length
          ? buildDerivedFunctionChain(
              source.id,
              steps,
              pipeline.includes("functions")
                ? pipeline.slice(0, pipeline.indexOf("functions")).reduce(
                    (input, pass) => buildPipelinePass(pass, input),
                    `?${source.id}`,
                  )
                : `?${source.id}`,
            )
          : pipeline.includes("functions")
            ? pipeline.slice(0, pipeline.indexOf("functions")).reduce(
                (input, pass) => buildPipelinePass(pass, input),
                `?${source.id}`,
              )
            : `?${source.id}`
      }
      readOnly
      rows={4}
      className="font-mono text-xs"
    />
  </div>
</TabsContent>

            <TabsContent value="strings" className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-1 py-2">
  <div className="max-h-[22vh] space-y-3 overflow-y-auto rounded border p-3 text-sm">
                <div className="space-y-1">
                  <div className="font-medium">Add text operation</div>

                  <div className="flex flex-wrap gap-2">
                    <StyledSelect
                      aria-label="Next text operation"
                      className="min-w-0 flex-1 "
                      value={nextTextOperation}
                      onChange={event => setNextTextOperation(event.target.value as DerivedTextOperation)}
                    >
                      {DERIVED_TEXT_CATALOG.map(item => (
                        <option key={item.id} value={item.id}>{item.label}</option>
                      ))}
                    </StyledSelect>

                    <Button variant="outline"
                      type="button"
                      disabled={textSteps.length >= 32}
                      size="sm"
                      onClick={addTextOperation}
                    >
                      <Plus className="mr-1 size-4" aria-hidden="true"/> Add
                    </Button>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    Each subsequent operation wraps the preceding output. Operations are listed from innermost to outermost.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="font-medium">Text chain ({textSteps.length}/32)</div>

                  <ol className="space-y-2">
                    {textSteps.map((step, index) => {
                      const spec = DERIVED_TEXT_CATALOG.find(item => item.id === step.operation);

                      return (
                        <li key={step.id} className="space-y-2 rounded border p-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="w-7 text-xs tabular-nums text-muted-foreground">
                              {index + 1}.
                            </span>

                            <StyledSelect
                              aria-label={`Text operation ${index + 1}`}
                              className="min-w-[165px] flex-1"
                              value={step.operation}
                              onChange={event => setTextSteps(current =>
                                current.map(item =>
                                  item.id === step.id
                                    ? {
                                        ...item,
                                        operation: event.target.value as DerivedTextOperation,
                                        pattern: "",
                                        replacement: "",
                                        flags: "",
										start:"1",
										length:"1",
                                      }
                                    : item
                                )
                              )}
                            >
                              {DERIVED_TEXT_CATALOG.map(item => (
                                <option key={item.id} value={item.id}>{item.label}</option>
                              ))}
                            </StyledSelect>

                            <Button variant="outline"
                              type="button"
                              aria-label={`Move text operation ${index + 1} inward`}
                              disabled={index === 0}
                              size="icon"
                              onClick={() => moveTextStep(index, -1)}
                            >
                              <ArrowUp className="size-4" aria-hidden="true"/>
                            </Button>

                            <Button variant="outline"
                              type="button"
                              aria-label={`Move text operation ${index + 1} outward`}
                              disabled={index === textSteps.length - 1}
                              size="icon"
                              onClick={() => moveTextStep(index, 1)}
                            >
                              <ArrowDown className="size-4" aria-hidden="true"/>
                            </Button>

                            <Button variant="outline"
                              type="button"
                              aria-label={`Remove text operation ${index + 1}`}
                              size="sm"
                              onClick={() => setTextSteps(current =>
                                current.filter(item => item.id !== step.id)
                              )}
                            >
                              <Trash2 className="mr-1 size-4" aria-hidden="true"/> Remove
                            </Button>
                          </div>

                          {spec && (
                            <p className="pl-9 text-xs text-muted-foreground">
                              {spec.description}
                            </p>
                          )}

                          {(step.operation === "replace" || step.operation === "regex") && (
                            <div className="grid gap-2 sm:grid-cols-2">
                              <Label className="block space-y-1">
                                <span className="text-xs">Pattern</span>
                                <Input
                                  aria-label={`Pattern for text operation ${index + 1}`}
                                  className="w-full  font-mono text-xs"
                                  value={step.pattern}
                                  onChange={event => setTextSteps(current =>
                                    current.map(item =>
                                      item.id === step.id
                                        ? { ...item, pattern: event.target.value }
                                        : item
                                    )
                                  )}
                                />
                              </Label>

                              <Label className="block space-y-1">
                                <span className="text-xs">Regex flags</span>
                                <Input
                                  aria-label={`Regex flags for text operation ${index + 1}`}
                                  placeholder="i, m, s, x"
                                  className="w-full  font-mono text-xs"
                                  value={step.flags}
                                  onChange={event => setTextSteps(current =>
                                    current.map(item =>
                                      item.id === step.id
                                        ? { ...item, flags: event.target.value }
                                        : item
                                    )
                                  )}
                                />
                              </Label>
                            </div>
                          )}





                          {step.operation === "substr" && (
                            <div className="grid gap-2 pl-9 sm:grid-cols-2">
                              <Label className="block space-y-1">
                                <span className="text-xs">Start (SPARQL one-based)</span>
                                <Input
                                  type="number"
                                  min="1"
                                  step="1"
                                  aria-label={`Substring start for text operation ${index + 1}`}
                                  className="w-full  font-mono text-xs"
                                  value={step.start}
                                  onChange={event => setTextSteps(current =>
                                    current.map(item =>
                                      item.id === step.id
                                        ? { ...item, start: event.target.value }
                                        : item
                                    )
                                  )}
                                />
                              </Label>

                              <Label className="block space-y-1">
                                <span className="text-xs">Length</span>
                                <Input
                                  type="number"
                                  min="0"
                                  step="1"
                                  aria-label={`Substring length for text operation ${index + 1}`}
                                  className="w-full  font-mono text-xs"
                                  value={step.length}
                                  onChange={event => setTextSteps(current =>
                                    current.map(item =>
                                      item.id === step.id
                                        ? { ...item, length: event.target.value }
                                        : item
                                    )
                                  )}
                                />
                              </Label>
                            </div>
                          )}



                          {(step.operation === "replace" || step.operation === "concat") && (
                            <Label className="block space-y-1 pl-9">
                              <span className="text-xs">
                                {step.operation === "replace" ? "Replacement" : "Suffix"}
                              </span>
                              <Input
                                aria-label={`${step.operation === "replace" ? "Replacement" : "Suffix"} for text operation ${index + 1}`}
                                className="w-full  font-mono text-xs"
                                value={step.replacement}
                                onChange={event => setTextSteps(current =>
                                  current.map(item =>
                                    item.id === step.id
                                      ? { ...item, replacement: event.target.value }
                                      : item
                                  )
                                )}
                              />
                            </Label>
                          )}
                        </li>
                      );
                    })}

                    {!textSteps.length && (
                      <li className="rounded border border-dashed p-3 text-xs text-muted-foreground">
                        Choose a text operation and click Add. Each subsequent operation wraps the preceding output.
                      </li>
                    )}
                  </ol>
                </div>
              </div>


<div className="space-y-2">
  <Label htmlFor="text-sparql-output">SPARQL output</Label>
  <Textarea
    id="text-sparql-output"
    value={
      textSteps.length
        ? buildDerivedTextChain(
            source.id,
            textSteps,
            pipeline.includes("strings")
              ? pipeline.slice(0, pipeline.indexOf("strings")).reduce(
                  (input, pass) => buildPipelinePass(pass, input),
                  `?${source.id}`,
                )
              : `?${source.id}`,
          )
        : pipeline.includes("strings")
          ? pipeline.slice(0, pipeline.indexOf("strings")).reduce(
              (input, pass) => buildPipelinePass(pass, input),
              `?${source.id}`,
            )
          : `?${source.id}`
    }
    readOnly
    rows={4}
    className="font-mono text-xs"
  />
</div>

            </TabsContent>

            <TabsContent value="expression" className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{advancedSparql ? `Advanced clauses using ?${source.id}. Use BIND, FILTER, and VALUES; bind the final value as ?output.` : "A single SPARQL scalar expression."}</p>
                <label className="inline-flex shrink-0 items-center gap-2 text-sm font-medium">
                  <span>Advanced</span>
                  <Switch
                    checked={advancedSparql}
                    onCheckedChange={value => {setAdvancedSparql(value);setPreview(null);}}
                    aria-label="Advanced SPARQL Block"
                  />
                </label>
              </div>
              {advancedSparql
                ? <CodeBlock code={sparqlBlock} language="sparql" filename="derived-facet-block.sparql" editable onChange={setSparqlBlock} className="h-full min-h-0 w-full min-w-0 max-w-full flex-1"/>
                : <CodeBlock code={expression} language="sparql" filename="derived-facet.sparql" editable onChange={setExpression} className="h-full min-h-0 w-full min-w-0 max-w-full flex-1"/>}
            </TabsContent>








<TabsContent value="switch" className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden space-y-3 px-1 py-2">
<div className="space-y-3 rounded border p-3 text-sm">
<p className="text-xs text-muted-foreground">Cases are evaluated in order. The first matching case supplies the output; ELSE supplies the default. Enter SPARQL scalar expressions so numeric, string, and RDF terms retain their types.</p>
<div className="rounded border bg-muted/30 px-3 py-2 text-xs">Switch input: <code>?{source.id}</code></div>
<div className="flex items-center justify-between gap-2"><span className="font-medium">Cases ({switchCases.length})</span><Button type="button" size="sm" variant="outline" disabled={switchCases.length>=32} onClick={()=>setSwitchCases(current=>[...current,{id:String(++switchCaseCounter.current),operator:"=",value:"",output:""}])}><Plus className="mr-1 size-4"/>Add Case</Button></div>
<ol className="space-y-2">{switchCases.map((item,index)=><li key={item.id} className="space-y-2 rounded border p-2"><div className="flex items-center justify-between"><span className="text-xs font-medium">Case {index+1}</span><Button type="button" size="sm" variant="ghost" onClick={()=>setSwitchCases(current=>current.filter(row=>row.id!==item.id))}><Trash2 className="mr-1 size-4"/>Remove</Button></div>
<div className="grid gap-2 sm:grid-cols-[110px_minmax(0,1fr)]"><Label className="space-y-1 text-xs">Operator<StyledSelect aria-label={`Switch case ${index+1} operator`} className="w-full" value={item.operator} onChange={event=>setSwitchCases(current=>current.map(row=>row.id===item.id?{...row,operator:event.target.value as DerivedSwitchCase["operator"]}:row))}><option value="=">=</option><option value="!=">!=</option><option value=">">&gt;</option><option value=">=">&gt;=</option><option value="<">&lt;</option><option value="<=">&lt;=</option></StyledSelect></Label>
<Label className="space-y-1 text-xs">Comparison value<Input value={item.value} onChange={event=>setSwitchCases(current=>current.map(row=>row.id===item.id?{...row,value:event.target.value}:row))} placeholder={'e.g. 7.5 or "critical"'} className="font-mono text-xs"/></Label></div>
<Label className="block space-y-1 text-xs">Output expression<Input value={item.output} onChange={event=>setSwitchCases(current=>current.map(row=>row.id===item.id?{...row,output:event.target.value}:row))} placeholder={'e.g. "high" or ?output'} className="font-mono text-xs"/></Label></li>)}</ol>
<Label className="block space-y-1 text-xs">ELSE output<Input value={switchElse} onChange={event=>setSwitchElse(event.target.value)} placeholder={'e.g. "low"'} className="font-mono text-xs"/></Label>
<div className="space-y-1"><div className="text-xs font-medium">Generated SPARQL</div><Textarea readOnly rows={5} value={switchCases.length&&switchElse.trim()?buildDerivedSwitchExpression(pipeline.includes("switch")?pipeline.slice(0,pipeline.indexOf("switch")).reduce((input,pass)=>buildPipelinePass(pass,input),`?${source.id}`):`?${source.id}`,switchCases,switchElse):"Complete at least one case and the ELSE output."} className="font-mono text-xs"/></div>
</div></TabsContent>

{virtuosoBifSupported && <TabsContent value="bif" className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden space-y-3 px-1 py-2">
  <div className="space-y-3 rounded border p-3 text-sm">
    <p className="text-xs text-muted-foreground">
      Functions are enumerated from this Graph Server's Virtuoso BIF registry. The incoming pipeline value is bound to the first argument; remaining arguments are ordered SPARQL expressions.
    </p>
    {!bifProbeRequested ? <div className="flex flex-col items-start gap-2 rounded border border-dashed p-3">
      <p className="text-xs text-muted-foreground">Virtuoso BIF registry discovery runs only when requested. It can issue many SPARQL queries.</p>
      <Button type="button" variant="outline" disabled={!graphServerUrl || refreshingBif} onClick={probeBifs}>
        {refreshingBif ? "Probing BIFs…" : "Probe BIFs"}
      </Button>
      {bifRefreshError && <ErrorDetails prefix="BIF catalog probe" error={bifRefreshError}/>}
    </div> : <>
    <Input aria-label="Filter BIF functions" value={bifSearch} onChange={event=>setBifSearch(event.target.value)} placeholder="Filter by function name…" />
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{activeBifProgress ? `${activeBifProgress.completedCount.toLocaleString()} of ${activeBifProgress.functionCount.toLocaleString()} functions loaded` : graphServer?.metadata?.bif.complete ? `${graphServer.metadata.bif.functionCount.toLocaleString()} functions · ${graphServer.metadata.discoveredAt}` : "Catalog not loaded"}</span>
      <InputGroup className="w-auto flex-nowrap">
        <InputGroupAddon align="inline-end" className="gap-1 px-1">
          <InputGroupButton type="button" variant="ghost" disabled={!graphServerUrl || refreshingBif} onClick={()=>{
            if (!graphServerUrl) return;
            setRefreshingBif(true);
            setBifProgress(null);
            setBifRefreshError("");
            window.dispatchEvent(new CustomEvent("maestro:graph-server-metadata-refresh",{detail:{endpoint:graphServerUrl}}));
          }}>
            <RefreshCw className={refreshingBif?"size-3.5 animate-spin":"size-3.5"} aria-hidden="true"/>
            {refreshingBif?"Refreshing…":"Refresh catalog"}
          </InputGroupButton>
          {bifRefreshError && <ErrorDetails prefix="BIF catalog refresh" error={bifRefreshError} iconOnly className="rounded p-1.5"/>}
        </InputGroupAddon>
      </InputGroup>
    </div>

    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-between" aria-label="Virtuoso BIF function">
          <span className="min-w-0 truncate">{selectedBif ? selectedBif.canonicalName : "Choose a BIF function…"}</span>
          <ChevronDown className="ml-2 size-4 shrink-0 opacity-60" aria-hidden="true"/>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto">
        <DropdownMenuLabel>{matchingBifs.length.toLocaleString()} matching functions</DropdownMenuLabel>
        {matchingBifs.length ? matchingBifs.map(item=><DropdownMenuItem key={item.canonicalName} onSelect={()=>{
          if(!pipeline.includes("bif")) {
            if(pipeline.length>=3){setError("The pipeline already has three stages. Remove a stage before adding BIF.");return;}
            setPipeline(current=>current.includes("bif")?current:[...current,"bif"]);
          }
          setBifStage({canonicalName:item.canonicalName,arguments:defaultBifArguments(item,"{{input}}")});
          setError("");
        }}>
          <span className="min-w-0 flex-1 truncate font-mono">{item.canonicalName}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{item.minArgCount ?? "?"}–{item.maxArgCount ?? "?"}</span>
          {selectedBif?.canonicalName===item.canonicalName && <Check className="size-3.5 shrink-0" aria-hidden="true"/>}
        </DropdownMenuItem>) : <DropdownMenuItem disabled>No matching BIF functions</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {!graphServer?.metadata?.bif.complete && !activeBifProgress?.functions.length && <p className="text-xs text-muted-foreground">The BIF catalog is not yet available for this Graph Server. Refresh to stream each successful batch into this list.</p>}
    {activeBifProgress && <p className="text-xs text-muted-foreground">Catalog entries appear as metadata batches succeed. Failed batches are logged and skipped; available entries remain selectable.</p>}
    {selectedBif && bifStage && <>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Canonical name</dt><dd className="font-mono">bif:{selectedBif.canonicalName}</dd>
        <dt className="text-muted-foreground">Namespace</dt><dd>bif:</dd>
        <dt className="text-muted-foreground">Arguments</dt><dd>{selectedBif.minArgCount ?? "?"} minimum · {selectedBif.maxArgCount ?? "?"} maximum · increment {selectedBif.argCountIncrement ?? "?"}</dd>
        <dt className="text-muted-foreground">Return type</dt><dd>{selectedBif.returnType?.value ?? "Not supplied"}</dd>
        <dt className="text-muted-foreground">Aliases</dt><dd className="break-all">{selectedBif.aliases.map(alias=>alias.value).join(", ") || "None reported"}</dd>
        <dt className="text-muted-foreground">Capability flags</dt><dd className="break-all">{Object.entries(selectedBif.flags).map(([key,value])=>`${key}=${value?.value ?? "unknown"}`).join(" · ")}</dd>
      </dl>
      <div className="space-y-2">
        <div className="text-xs font-medium">Ordered arguments</div>
        {bifStage.arguments.map((argument,index)=><Label key={index} className="block space-y-1 text-xs">
          Argument {index+1}{index===0?" · pipeline input":""}
          {index===0
            ? <Input value={`Pipeline input · ?${source.id}`} readOnly aria-label="First BIF argument, pipeline input"/>
            : <Input value={argument} onChange={event=>setBifStage(current=>current?{...current,arguments:current.arguments.map((value,i)=>i===index?event.target.value:value)}:current)} placeholder="SPARQL expression" aria-label={`BIF argument ${index+1}`} className="font-mono text-xs"/>
          }
        </Label>)}
        <Button type="button" variant="outline" size="sm" disabled={selectedBif.maxArgCount===null || bifStage.arguments.length>=selectedBif.maxArgCount} onClick={()=>setBifStage(current=>current?{...current,arguments:[...current.arguments,""]}:current)}>Add argument</Button>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer">All server-supplied metadata</summary>
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2">{JSON.stringify(selectedBif,null,2)}</pre>
      </details>
    </>}
    </>}
  </div>
</TabsContent>}

<TabsContent value="pipeline" className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-1 py-2">
  <div className="space-y-3 rounded border p-3 text-sm">
    <div className="font-medium">Pipeline passes ({pipeline.length}/3)</div>

    <div className="flex flex-wrap gap-2">
      <StyledSelect
        aria-label="Pipeline pass type"
        className="min-w-0 flex-1 "
        value={nextPipelineMode}
        onChange={event =>
          setNextPipelineMode(event.target.value as DerivedPassMode)
        }
        disabled={!availablePipelineModes.length}
      >
        {availablePipelineModes.map(item => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </StyledSelect>

      <Button variant="outline"
        type="button"
        size="sm"
        disabled={!availablePipelineModes.length || pipeline.length >= 5}
        onClick={addPipelinePass}
      >
        <Plus className="mr-1 size-4" aria-hidden="true"/> Add
      </Button>
    </div>

    <ol className="space-y-2">
      {pipeline.map((pass, index) => (
        <li
          key={pass}
          className="flex items-center justify-between gap-2 rounded border px-3 py-2"
        >
          <span>
            {index + 1}.{" "}
            {pipelineModes.find(item => item.value === pass)?.label}
          </span>

          <Button variant="outline"
            type="button"
            size="sm"
            onClick={() => removePipelinePass(pass)}
          >
            <Trash2 className="mr-1 size-4" aria-hidden="true"/> Remove
          </Button>
        </li>
      ))}

      {!pipeline.length && (
        <li className="rounded border border-dashed p-3 text-xs text-muted-foreground">
          No pipeline configured. Each editor uses the source node variable ?{source.id}.
        </li>
      )}
    </ol>
  </div>
</TabsContent>




          </Tabs>

          <div className="min-w-0 space-y-2 rounded border p-3 text-xs" aria-live="polite">
            <div className="flex items-center justify-between gap-2">
              <strong>Preview</strong>
              <Button variant="outline"
                type="button"
                disabled={previewBusy || !expressionText.trim()}
                size="sm"
                onClick={requestPreview}
              >
                {previewBusy ? "Evaluating…" : "Preview input output"}
              </Button>
            </div>

            {preview?.error && (
              <ErrorDetails prefix="Derived facet preview" error={preview.error} />
            )}

            {preview && !preview.error && (
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">Input</dt>
                <dd className="break-all font-mono">
                  {preview.input} <span className="text-muted-foreground">({preview.inputType})</span>
                </dd>

                {preview.operands?.filter(operand => operand.id !== source.id).map(operand => (
                  <div key={operand.id} className="contents">
                    <dt className="text-muted-foreground">
                      {references.find(ref => ref.id === operand.id)?.label ?? operand.id} · ?{operand.id}
                    </dt>
                    <dd className="break-all font-mono">
                      {operand.value} <span className="text-muted-foreground">({operand.datatype})</span>
                    </dd>
                  </div>
                ))}

                <dt className="text-muted-foreground">Output</dt>
                <dd className="break-all font-mono">
                  {preview.output} <span className="text-muted-foreground">({preview.outputType})</span>
                </dd>
              </dl>
            )}

            {!preview && (
              <div className="text-muted-foreground">
                Preview fetches one source value from the active FCT scope and evaluates the expression using the selected Virtuoso server. No local approximation.
              </div>
            )}
          </div>

          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Missing and invalid values</summary>
            <p className="py-2">
              Missing relationships follow ordinary FCT matching. Evaluation errors leave derived bindings unbound; zero, false, and empty strings remain distinct. No automatic substitutions or conditional controls.
            </p>
          </details>

          {error && <ErrorDetails prefix="Derived facet" error={error} />}
        </div>
      </div>
       <DialogFooter className="shrink-0 border-t pt-3">
          <Button variant="outline"
            type="button"
            size="default"
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>

          <Button variant="outline"
            type="button"
            size="default"
            disabled={!name.trim()}
            onClick={() => apply(false)}
          >
            Apply
          </Button>

          <Button variant="default"
            type="button"
            size="default"
            disabled={!name.trim()}
            onClick={() => apply(true)}
          >
            <span className="inline-flex items-center gap-1">
  Apply and Go To
  <ArrowRight className="size-4" aria-hidden="true" />
</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;

}

export function PersonalFacetButtonTray({
  source,
  pageTerms,
  actions,
  approvalRevision,
  sessionKey,
  sessionActive,
  coordinator,
  scope,
  generation,
  foregroundReady,
  fctEndpoints,
  sampleValues,
  facetPopulations,
}: DiscoveryAuthority & {
  source?: FctQueryNode;
  pageTerms: readonly SparqlBindingTerm[];
  actions: LeftWidgetTrayAction[];
  approvalRevision: number;
  sessionActive: boolean;
  foregroundReady: boolean;
  fctEndpoints: EndpointOption[];
  sampleValues: readonly FctResult[];
  facetPopulations: readonly { uri: string; values: readonly FctResult[] }[];
}) {
  const property = source?.attributes.iri ?? "";
  const [regexProviderEnabled, setRegexProviderEnabled] = useState<Record<string, boolean>>({});
  const [approval, setApproval] = useState<{
    property: string; revision: number; sessionKey: string; generation: number; fields: DerivedRegexField[]; error: string;
  } | null>(null);
  useEffect(() => {
    // XState signedIn is authoritative. A stale facet can remain mounted for a
    // render after logout; it may not contact the personal provider store.
    if (!sessionActive || !sessionKey || !foregroundReady || !property || !source) { setApproval(null); return; }
    const controller = new AbortController();
    coordinator.execute(scope, signal => discoverApprovedRegexDerivations(property, signal, scope), controller.signal, generation,
      {personalSessionKey:sessionKey,dedupeKey:JSON.stringify(["derived-facet-discovery",approvalRevision,property])})
      .then(fields => { if (!controller.signal.aborted && coordinator.isPersonalForegroundScope(scope,generation,sessionKey)) setApproval({property,revision:approvalRevision,sessionKey,generation,fields,error:""}); })
      .catch(error => { if (!controller.signal.aborted && !isCancelled(error) && coordinator.isPersonalForegroundScope(scope,generation,sessionKey)) setApproval({property,revision:approvalRevision,sessionKey,generation,fields:[],
        error: error instanceof Error ? error.message : String(error) }); });
    return () => controller.abort();
  }, [property, source?.id, approvalRevision, sessionKey, sessionActive, coordinator, scope.tab, scope.ribbon, generation, foregroundReady]);
  const approvedForScope = sessionActive && !!sessionKey && approval?.property === property &&
    approval.revision === approvalRevision && approval.sessionKey === sessionKey && approval.generation === generation && foregroundReady;
  const fields = approvedForScope ? approval.fields : [];
  const regexProviders = useMemo(() => [...new Map(fields.filter(field => field.providerUri).map(field => [field.providerUri!, {
    uri:field.providerUri!, label:field.providerLabel || field.label, icon:field.providerIcon || "mail",
  }] as const)).values()], [fields]);
  const enabledRegexProviderUris = useMemo(() => regexProviders.filter(provider => regexProviderEnabled[provider.uri] !== false).map(provider => provider.uri), [regexProviders, regexProviderEnabled]);
  const enabledRegexFields = useMemo(() => fields.filter(field => enabledRegexProviderUris.includes(field.providerUri ?? "")), [fields, enabledRegexProviderUris]);
  const {tree}=useFctQuery();
  function byRid(nodes:FctQueryNode[],rid:string):FctQueryNode|undefined{for(const n of nodes){if(n.attributes.rid===rid)return n;const found=byRid(n.children,rid);if(found)return found;}}
  const editSource=source&&["inline","function","sparql-block","regex","split"].includes(source.attributes.derive??"")&&source.attributes.pid?byRid(tree.children,source.attributes.pid):undefined;
  const regexPreviewValues=editSource?.attributes.iri?facetPopulations.find(item=>item.uri===editSource.attributes.iri)?.values??[]:sampleValues;
  // Regex-derived facets replace the Regex action; split facets replace
  // the provider-derived action; inline/function/SPARQL-block facets replace
  // the ordinary Derive action.
  const editTriggerId = source?.attributes.derive === "regex" ? "regex" : source?.attributes.derive === "split" ? "derived" : "inline";
  const editAction: LeftWidgetTrayAction | undefined = editSource && source ? {
    id: editTriggerId,
    label: "Edit derived facet",
    icon: <Pencil className="size-4"/>,
    render: source.attributes.derive === "regex"
      ? <NamedRegexCreateButton relationship={editSource} propertyUri={editSource.attributes.iri??property} sampleValues={regexPreviewValues} editNode={source}/>
      : <InlineDerivedFacetButton source={editSource} fctEndpoints={fctEndpoints} editNode={source} pageTerms={pageTerms} coordinator={coordinator} scope={scope} generation={generation}/>,
  } : undefined;
  const inlineDeriveAction: LeftWidgetTrayAction = editAction?.id === "inline" ? editAction : {
    id: "inline",
    label: "Derive…",
    icon: <SquareFunction className="size-4"/>,
    // Keep the action visible on every Personal facet. A facet without a
    // resolved FCT relationship cannot launch the editor yet, so show the
    // same action disabled rather than silently removing it from the tray.
    render: source
      ? <InlineDerivedFacetButton source={source} fctEndpoints={fctEndpoints} pageTerms={pageTerms} coordinator={coordinator} scope={scope} generation={generation}/>
      : <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<SquareFunction className="size-4" aria-hidden="true"/>), {
          "type":"button", "disabled":true, "aria-label":"Derive…", "title":"Derive… requires a bound query-tree property",
        })}/><TooltipContent>Derive… requires a bound query-tree property</TooltipContent></Tooltip>,
  };
  const available = [
    inlineDeriveAction,
    ...regexProviders.map((provider,index) => {
      const enabled = regexProviderEnabled[provider.uri] !== false;
      return {id:`regex-provider-${index}`,label:`${enabled ? "Disable" : "Enable"} ${provider.label}`,
        icon:<ProviderIcon name={provider.icon} fallbackName="mail" className="size-4" aria-hidden="true"/>,
        pressed:enabled,onSelect:()=>setRegexProviderEnabled(current=>({...current,[provider.uri]:!enabled}))};
    }),
    ...actions,
  ].map(action => action.id === "regex" && editAction?.id === "regex" ? editAction : action.id === "derived" ? editAction?.id === "derived" ? editAction : {
    ...action, when: Boolean(source && enabledRegexFields.length),
    render: source && enabledRegexFields.length ? <DerivedFacetButton source={source} coordinator={coordinator} scope={scope} generation={generation} sessionKey={sessionKey} approvalRevision={approvalRevision} enabledProviderUris={enabledRegexProviderUris} /> : undefined,
  } : action);
  return <>
    <LeftWidgetButtonTray actions={available} alwaysVisible />
    {approvedForScope && approval.error && <ErrorDetails prefix="Derived facet provider discovery" error={approval.error} />}
  </>;
}
