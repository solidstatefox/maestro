"use client";
import { getOtcTranscodersGraph, getShaclPoliciesGraph, getServerStatusGraph } from "@/constants";

import { graphForPrefix, type PersonalAuthSession } from "@/lib/personal-auth";
import type { ProviderKind } from "@/lib/provider-catalog-xslt";

/** The same manifest-relative graph paths used by /graph seeding. No config HTTP request. */
export function providerCatalogGraph(session: PersonalAuthSession | null | undefined, providerKind: ProviderKind) {
  if (!session?.graphPrefix || !session.graphStore) throw new Error("Log in to the personal graph server first.");
  const base = graphForPrefix(session.graphPrefix);
  const graph = providerKind === "formats" ? "$ALL$" : providerKind === "transcoders" ? `${getOtcTranscodersGraph(base)}` : `${getShaclPoliciesGraph(base)}`;
  return { graph, personalEndpointUrl: session.graphStore };
}
export function historyGraph(session: PersonalAuthSession | null | undefined) {
  if (!session?.graphPrefix || !session.graphStore) throw new Error("Log in to the personal graph server first.");
  return { historyGraph: graphForPrefix(session.graphPrefix), personalEndpointUrl: session.graphStore };
}

/** Private per-account graph for append-only Graph Server health history. */
export const graphServerStatusGraph = (base: string) => getServerStatusGraph(base);
