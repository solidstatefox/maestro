"use client";
import { ErrorDetails } from "@/components/ui/error-details";
import { useState, type ReactNode } from "react";
import { Menu } from "@base-ui/react/menu";
import { CircleCheck, CircleAlert, CircleX } from "lucide-react";
import type { ProviderDiagnostic } from "@/lib/client-provider-diagnostics";

/** Hover-only presentation. Activation and diagnostic reads are owned by the
 * query-scoped shared inventory in AppBarSection, never by hover. */
export function ViewDiagnosticsHover({ children, enabled, providerUris, entries, loading, error }: {
  children: ReactNode; enabled: boolean; providerUris: string[]; entries: ProviderDiagnostic[]; loading: boolean; error: string;
}) {
  const [hovered, setHovered] = useState(false);
  return <Menu.Root open={enabled && hovered} onOpenChange={setHovered}>
    <Menu.Trigger nativeButton={false} openOnHover delay={100} closeDelay={250}
      render={<span className="inline-flex shrink-0 items-stretch">{children}</span>} />
    {enabled && <Menu.Portal>
      <Menu.Positioner side="bottom" align="center" sideOffset={8}
        positionMethod="fixed" collisionPadding={12}
        collisionAvoidance={{ side: "flip", align: "shift", fallbackAxisSide: "none" }}
        className="z-[500] max-w-[calc(100vw-1.5rem)]">
        <Menu.Popup aria-label="View provider diagnostics"
          className="max-h-[min(70vh,32rem)] w-[min(36rem,calc(100vw-1.5rem))] overflow-y-auto overflow-x-hidden rounded-md border border-border bg-popover p-3 text-left text-popover-foreground shadow-xl">
          <span className="block pb-2 text-xs font-semibold">Providers and policies activated for the current query or population</span>
          {loading && <span className="block text-xs text-muted-foreground">Loading activation diagnostics…</span>}
          {!loading && !error && providerUris.length === 0 && <span className="block py-2 text-xs text-muted-foreground">No providers or policies have been activated for this query or population.</span>}
          {error && <ErrorDetails prefix="View diagnostics" error={error} />}
          {(["Policies", "mui:Providers"] as const).map(category => <span key={category} className="block pb-2">
            <span className="block border-b py-1 text-xs font-semibold">{category}</span>
            {!loading && !entries.some(entry => entry.category === category) && <span className="block py-1 text-xs text-muted-foreground">No definitions found</span>}
            {entries.filter(entry => entry.category === category).map(entry => {
              const Indicator = entry.validation === "pass" ? CircleCheck : entry.validation === "fail" ? CircleX : CircleAlert;
              const color = entry.validation === "pass" ? "text-green-600 dark:text-green-400" : entry.validation === "fail" ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400";
              return <span key={`${category}:${entry.uri}`} className="flex items-start gap-2 border-b border-border/40 px-1 py-1.5 text-xs">
                <span title={entry.validation === "unknown" ? "No conclusive SHACL ValidationReport" : `SHACL ${entry.validation}`} className="mt-0.5 inline-flex size-3.5 shrink-0">
                  <Indicator className={`size-3.5 ${color}`} aria-label={`SHACL: ${entry.validation}`} />
                </span>
                <span className="block min-w-0 flex-1">
                  <span className="block truncate font-medium" title={entry.uri}>{entry.name}</span>
                  <span className="block truncate text-muted-foreground" title={entry.component}>{entry.component}</span>
                </span>
              </span>;
            })}
          </span>)}
          <span className="block text-[11px] text-muted-foreground">Green: conforms · Red: fails · Amber: report unavailable or inconclusive. Read-only; no navigation.</span>
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>}
  </Menu.Root>;
}
