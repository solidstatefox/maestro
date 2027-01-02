"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { ShieldAlert, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { acceptTlsRisk, checkTls, emptyTlsState, loadTlsState, onTlsExceptionRequest, revokeTlsRisk, subscribeTlsState,
  tlsOrigin, tlsStateSnapshot } from "@/lib/graph-server-tls-state";

const useTlsState = () => useSyncExternalStore(subscribeTlsState, tlsStateSnapshot, emptyTlsState);
const HOSTNAME_ERROR = "ERR_TLS_CERT_ALTNAME_INVALID";

/** "Not secure" marker: amber while not accepted, red while the exception is in use. */
export function GraphServerTlsBadge({ url }: { url: string }) {
  const record = useTlsState()[tlsOrigin(url) ?? ""];
  if (!record) return null;
  const Icon = record.accepted ? ShieldOff : ShieldAlert;
  const text = record.accepted ? "Not secure: certificate exception in use" : "Not secure: certificate problem, not accepted";
  return <span title={`${text} (${record.code})`} className={`flex shrink-0 items-center gap-1 text-xs font-medium ${record.accepted ? "text-red-600" : "text-amber-600"}`}>
    <Icon aria-hidden="true" className="size-3.5" /><span className="sr-only">{text}</span>Not secure
  </span>;
}

/** Keeps certificate status current, and shows the exception dialog when an error popover asks for it. */
export function GraphServerTlsGuard({ url, onRefresh }: { url: string; onRefresh: () => void }) {
  const origin = tlsOrigin(url);
  const records = useTlsState();
  const [asking, setAsking] = useState("");
  const selected = records[origin ?? ""];
  const record = records[asking];
  useEffect(() => onTlsExceptionRequest(error => {
    // Prefer the endpoint named in the diagnostic; otherwise it concerns the selected server.
    const target = tlsOrigin(error.match(/Execution endpoint:\s*(\S+)/)?.[1] ?? "") ?? origin;
    if (!target) return;
    void checkTls(target).then(() => {
      const found = tlsStateSnapshot()[target];
      if (found && !found.accepted) setAsking(target);
      else onRefresh(); // Already fixed or already allowed: just run again.
    });
  }), [origin, onRefresh]);
  useEffect(() => {
    const check = () => {
      // Re-verify the selection and every remembered server, so fixed certificates are forgotten.
      void loadTlsState().then(() => Promise.all([...new Set([origin, ...Object.keys(tlsStateSnapshot())])]
        .filter((item): item is string => !!item).map(checkTls)));
    };
    check();
    const timer = window.setInterval(check, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [origin]);
  const blocked = record?.code === HOSTNAME_ERROR;
  return <>
    {origin && selected?.accepted && <Button size="sm" variant="ghost" className="shrink-0 text-xs text-red-600"
      onClick={() => { revokeTlsRisk(origin); onRefresh(); }}>Stop trusting</Button>}
    {record && <Dialog open onOpenChange={open => { if (!open) setAsking(""); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Connection is not secure</DialogTitle>
          <DialogDescription>
            {record.code === "CERT_HAS_EXPIRED" ? "The TLS certificate for this graph server has expired." : "The TLS certificate for this graph server could not be verified."}
            {" "}({record.code}) {blocked ? "It was issued for a different host name, so Maestro will not connect."
              : "Continuing may expose data and sign-in details to interception, or send requests to an impersonating server. The choice applies to this server only."}
          </DialogDescription>
        </DialogHeader>
        <p className="break-all text-sm">{asking}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAsking("")}>Cancel</Button>
          {!blocked && <Button variant="destructive" onClick={() => { acceptTlsRisk(asking); setAsking(""); onRefresh(); }}>Proceed anyway</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>}
  </>;
}
