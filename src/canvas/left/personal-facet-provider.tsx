"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { FctResult } from "@/canvas/utils/fct-response";
import { facetMembershipCount } from "@/canvas/utils/fct-response";
import type { FctQueryTree, FctQueryNode } from "@/lib/fct-query-api";
import { serializeFctQuery } from "@/lib/fct-query-api";
import { MaestroProviderHost } from "@/components/ui/maestro-provider-host";
import { useFacetProviderRendered } from "@/canvas/diagnostics/facet-provider-progress";
import type { MaestroQueryScope, MaestroQueryViewCoordinator } from "@/lib/app-lifecycle/query-view-ownership";
import type { ProviderPopulationEvidence } from "@/lib/maestro-provider-xslt";

const FCT_NS = "http://openlinksw.com/services/facets/1.0";
const escapeXml = (value: string) => value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");

/** Adapt the already parsed FCT response rows back to the FCT XML boundary.
 * The provider stylesheet, not this adapter, owns labels, visibility, selection,
 * weights, query projection and HTML. */
function facetResultsXml(values: readonly FctResult[]): string {
  const rows = values.map(value => {
    const columns = value.columns?.length ? value.columns : [
      {value:value.uri,attributes:{var:"c1",datatype:value.termType==="uri"?"uri":value.datatype??"string",...(value.lang?{"xml:lang":value.lang}:{})}},
      ...(facetMembershipCount(value) === undefined ? [] : [{value:String(facetMembershipCount(value)),attributes:{var:"ct",datatype:"integer"}}]),
      ...(value.title && value.title !== value.uri ? [{value:value.title,attributes:{var:"c2"}}] : []),
    ];
    return `<fct:row>${columns.map((column,index) => {
      const attributes = {...column.attributes};
      if (!attributes.var) attributes.var = index === 0 ? "c1" : index === 1 ? "ct" : `c${index+1}`;
      const serialized = Object.entries(attributes).filter(([name]) => /^[A-Za-z_:][A-Za-z0-9_.:-]*$/.test(name))
        .map(([name,value]) => ` ${name}="${escapeXml(String(value))}"`).join("");
      return `<fct:column${serialized}>${escapeXml(column.value)}</fct:column>`;
    }).join("")}</fct:row>`;
  }).join("");
  return `<fct:response xmlns:fct="${FCT_NS}"><fct:result type="list-count" columns="c1 ct c2">${rows}</fct:result></fct:response>`;
}

export function PersonalFacetProvider({ property, values, tree, selected, busy, error, stylesheet, providerUri, shapeUri, populationEvidence, providerAnnotations,
  componentUrn, foregroundCoordinator, foregroundOwner, foregroundGeneration, foregroundReady }: {
  property: string;
  values: FctResult[];
  tree: FctQueryTree;
  selected?: FctQueryNode;
  busy: boolean;
  error?: string;
  stylesheet: string;
  providerUri: string;
  shapeUri: string;
  populationEvidence?: ProviderPopulationEvidence;
  providerAnnotations?: Array<{ name: string; value: string; kind?: "iri" | "literal" }>;
  componentUrn: string;
  foregroundCoordinator: MaestroQueryViewCoordinator;
  foregroundOwner: MaestroQueryScope;
  foregroundGeneration: number;
  foregroundReady: boolean;
}) {
  const queryXml = useMemo(() => serializeFctQuery(tree), [tree]);
  const resultXml = useMemo(() => facetResultsXml(values), [values]);
  const metadata = useMemo(() => ({
    property,
    nodeId: selected?.id ?? "",
    busy: busy ? "true" : "false",
    error: error ?? "",
    shapeUri,
  }), [property, selected?.id, busy, error, shapeUri]);
  // Identity is a render token, not a serialized copy of the facet population.
  // The memo dependencies track the already-stable inputs by reference/value.
  const renderIdentity = useMemo(() => ({}), [
    stylesheet, providerUri, componentUrn, queryXml, resultXml, property,
    selected?.id, busy, error, populationEvidence, providerAnnotations,
  ]);
  const renderIdentityRef = useRef(renderIdentity);
  renderIdentityRef.current = renderIdentity;
  const [rendered, setRendered] = useState<{identity:object;ready:boolean}>({identity:{},ready:false});
  // Stable callback: changing facet values must not restart the provider host.
  const onRendered = useCallback(() => setRendered({identity:renderIdentityRef.current,ready:true}), []);
  useFacetProviderRendered(!busy && rendered.identity === renderIdentity && rendered.ready);
  return <MaestroProviderHost
    providerUri={providerUri}
    componentUrn={componentUrn}
    stylesheet={stylesheet}
    queryXml={queryXml}
    resultXml={resultXml}
    approved
    metadata={metadata}
    populationEvidence={populationEvidence}
    providerAnnotations={providerAnnotations}
    foregroundCoordinator={foregroundCoordinator}
    foregroundGeneration={foregroundGeneration}
    foregroundReady={foregroundReady}
    onRendered={onRendered}
    scope={foregroundOwner}
  />;
}
