"use client";

import { BadgeQuestionMark, BadgeCheck, BadgeX, BadgeAlert, AirVent } from "lucide-react";
import type { GraphServerMetadata, GraphServerSoftware } from "@/lib/server-metadata";

export type EndpointStatus = {
  id: string;
  status: number | null;
  state: "ok" | "degraded" | "server-error" | "http-error" | "timeout" | "unreachable" | "probe-error";
  testedUrl?: string;
  diagnostic?: string;
  cooldownUntil?: number;
  cooldownStartedAt?: number;
  cooldownOriginStatus?: number;
  cooldownRemainingSeconds?: number;
  attempts?: Array<{ url: string; status: number | null; state: string; method?: string; query?: string;
    statusText?: string; contentType?: string; responseUrl?: string; location?: string;
    responseBody?: string; responseHeaders?: Record<string, string>; error?: string; errorName?: string; durationMs?: number }>;

};
/** Full diagnostic remains available to the browser rather than a generic state label. */
export function endpointHealthDetails(status?: EndpointStatus): string {
  if (!status) return "Not yet pinged";
  const remaining = status.cooldownUntil && status.cooldownUntil > Date.now()
    ? Math.max(1,status.cooldownRemainingSeconds ?? Math.ceil((status.cooldownUntil-Date.now())/1000)) : 0;
  const formatRemaining=(seconds:number)=>seconds>=3600?`${Math.floor(seconds/3600)}h ${Math.floor(seconds%3600/60)}m ${seconds%60}s`:seconds>=60?`${Math.floor(seconds/60)}m ${seconds%60}s`:`${seconds}s`;
  const legacyCooldown = status.attempts?.map(attempt => attempt.responseHeaders?.["x-maestro-endpoint-cooldown"]).find(Boolean);
  const header = remaining>0 ? `Endpoint cooldown · ${formatRemaining(remaining)} remaining${status.cooldownOriginStatus? ` (upstream HTTP ${status.cooldownOriginStatus})`:""}`
    : legacyCooldown ? `Endpoint cooldown until ${legacyCooldown} — no upstream request dispatched`
    : status.status === null ? status.state : `HTTP ${status.status} (${status.state})`;
  return [header, status.testedUrl, status.diagnostic,
    ...(status.attempts ?? []).map(a => [a.method, a.query, a.status === null ? a.state : `HTTP ${a.status}`,
      a.statusText, a.errorName, a.error, a.contentType, a.location,
      a.responseHeaders ? JSON.stringify(a.responseHeaders) : "", a.responseBody,
      a.durationMs === undefined ? "" : `${a.durationMs} ms`].filter(Boolean).join(" · "))].filter(Boolean).join("\n");
}

export type EndpointUrlParameterMapping = {
  variable: string; property: string; required: boolean;
  builder?: string; source?: string; sourceUnit?: string; formatter?: string; locale?: string;
  style?: string; formatUnit?: string; unitDisplay?: string; useGrouping?: boolean;
  maximumFractionDigits?: number; quantityUnit?: string;
};
export type EndpointUrlParameters = { template: string; mappings: EndpointUrlParameterMapping[] };
export type EndpointOption = { id: string; label: string; url: string; editorUrl?: string; group: string; isPersonal?: boolean; schemeInferred?: boolean; metadata?: GraphServerMetadata; software?: GraphServerSoftware; metadataStatus?: "loading" | "ready" | "failed" | "cancelled"; metadataError?: string; urlParameters?: EndpointUrlParameters; editorUrlParameters?: EndpointUrlParameters };

/** Interpolate the endpoint cooldown from red at its start to blue at expiry. */
export function endpointCooldownColor(status?: EndpointStatus, now = Date.now()): string {
  const start = status?.cooldownStartedAt;
  const until = status?.cooldownUntil;
  if (!start || !until || until <= start) return "#3b82f6";
  const progress = Math.min(1, Math.max(0, (now - start) / (until - start)));
  const from = [239, 68, 68]; // red-500
  const to = [59, 130, 246]; // blue-500
  const rgb = from.map((channel, index) => Math.round(channel + (to[index] - channel) * progress));
  return `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`;
}

export function EndpointStatusIcon({ status }: { status?: EndpointStatus }) {
  // Cooldown is endpoint-level state and takes precedence over the last HTTP health result.
  if (status?.cooldownUntil && status.cooldownUntil>Date.now() && (status.cooldownRemainingSeconds??0)>0)
    return <AirVent aria-label="Graph server endpoint cooldown" className="size-4 shrink-0" style={{ color: endpointCooldownColor(status) }} />;
  // Distinguish "not yet polled" from a completed probe without an HTTP response.
  if (!status) return <BadgeQuestionMark aria-label="Not yet polled" className="size-4 shrink-0 text-muted-foreground" />;
  const httpStatus = status.status;
  if (httpStatus !== null && httpStatus>=200 && httpStatus<300 && status.state === "ok") return <BadgeCheck aria-label={`HTTP ${httpStatus}`} className="size-4 shrink-0 text-green-600" />;
  if (status.state === "degraded") return <BadgeAlert aria-label="Graph server connection degraded" className="size-4 shrink-0 text-amber-500" />;
  if (status.state === "probe-error") return <BadgeAlert aria-label="SPARQL health probe inconclusive" className="size-4 shrink-0 text-amber-500" />;
  if (httpStatus !== null && httpStatus >= 500) return <BadgeX aria-label={`HTTP ${httpStatus}`} className="size-4 shrink-0 text-red-600" />;
  if (httpStatus !== null && httpStatus >= 400) return <BadgeAlert aria-label={`HTTP ${httpStatus}`} className="size-4 shrink-0 text-orange-500" />;
  // A failed probe with no HTTP response must not be mistaken for "never polled".
  if (httpStatus === null) return <BadgeAlert aria-label={`Graph server ${status.state}`} className="size-4 shrink-0 text-orange-500" />;
  return <BadgeQuestionMark aria-label={`HTTP ${httpStatus}`} className="size-4 shrink-0 text-muted-foreground" />;
}

