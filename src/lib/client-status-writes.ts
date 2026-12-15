"use client";
import { writePersonalObservationOperation } from "@/lib/client-personal-sparql";
import type { RecordStatusName } from "@/lib/personal-status-vocabulary";

const validIri = (value: string): boolean =>
  value.length <= 4096 && /^[a-z][a-z\d+.-]*:[^\s<>"{}|^\x60\\]+$/i.test(value);

/** The browser sends only the requested status intent; the proxy loads the RDF
 * state machine, computes the XState transition and constructs the UPDATE. */
export async function setClientRecordStatus(
  hash: string, uri: string, status: RecordStatusName, enabled: boolean,
  signal?: AbortSignal, queryXml?: string,
): Promise<void> {
  if (!/^sha256:[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid query hash.");
  if (!validIri(uri)) throw new Error("Invalid status IRI.");
  if (status !== "Starred" && status !== "Seen") throw new Error("Unsupported Record status.");
  await writePersonalObservationOperation(
    { type: "setRecordStatus", hash, uri, status, enabled },
    signal, queryXml, "client-status-writes:setClientRecordStatus", undefined, undefined, null,
  );
}

export async function setClientHidden(
  uri: string, enabled: boolean, signal?: AbortSignal, queryXml?: string,
): Promise<void> {
  if (!validIri(uri)) throw new Error("Invalid status IRI.");
  await writePersonalObservationOperation(
    { type: "setHidden", uri, enabled },
    signal, queryXml, "client-status-writes:setClientHidden", undefined, undefined, null,
  );
}

/** A query-hash graph is a persistent RDF bus. Never synthesize an Unseen
 * assertion just because the resource appeared in Results. */
export async function recordClientLocatedPage(
  hash: string, uris: readonly string[], executionTime: string,
  signal?: AbortSignal, operationClockId?: string,
): Promise<void> {
  if (!/^sha256:[0-9a-f]{64}$/.test(hash)) throw new Error("Invalid query hash.");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(executionTime) || !Number.isFinite(Date.parse(executionTime)))
    throw new Error("Invalid execution timestamp.");
  const unique = [...new Set(uris)];
  if (unique.length > 150) throw new Error("Located page exceeds 150 resources.");
  if (!unique.length) return;
  if (unique.some(uri => !validIri(uri))) throw new Error("Invalid located resource IRI.");
  await writePersonalObservationOperation(
    { type: "recordLocatedPage", hash, uris: unique, executionTime },
    signal, undefined, "client-status-writes:recordClientLocatedPage", operationClockId,
  );
}
