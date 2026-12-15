"use client";

import type { ComponentProps } from "react";
import { Popover } from "@base-ui/react/popover";
import { AlertTriangle, Check, Copy, RotateCw } from "lucide-react";
import { createCopyButton } from "@/components/ui/copy-button";
import { ButtonGroup } from "@/components/ui/button-group";
import { ScrollArea } from "@/components/ui/base-scroll-area";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

/** Summarize a remote error without losing the original diagnostics. Never display
 * an echoed SPARQL query, stack trace, or HTML response inline in a small widget. */
const CopyDiagnosticButton = createCopyButton(<><Copy className="size-3.5" aria-hidden="true" />Copy</>, <><Check className="size-3.5" aria-hidden="true" />Copied</>, ["Copy full error", "Copied"]);
const COPY_DIAGNOSTIC_BUTTON_CLASS = "inline-flex items-center gap-1 rounded-md border border-input bg-background px-2 py-1 text-xs hover:bg-accent hover:text-accent-foreground";
export function shortErrorName(details: string): string {
  const value = details.trim();
  if (!value) return "Unknown error";
  // Linked Data diagnostics carry stage and nested transport cause on
  // separate lines. Surface both in the compact label while keeping the full
  // request/response details available in the popover and Copy action.
  if (/^Linked Data dereferencing failed\./i.test(value)) {
    const stage = value.match(/^Stage:\s*(.+)$/mi)?.[1]?.replace(/[.]\s*$/, "").trim();
    const cause = value.match(/^Cause:\s*(.+)$/mi)?.[1]?.trim();
    if (stage) {
      const detail = cause ? ` · ${cause.split(" <- ").at(-1)}` : "";
      const summary = `Failed at ${stage}${detail}`;
      return summary.length > 66 ? `${summary.slice(0, 63).trimEnd()}…` : summary;
    }
  }
  const sqlCode = value.match(/\b(?:SR|SQ)\d{3}\b/i)?.[0];
  const procedure = value.match(/(?:undefined|unknown) procedure\s+([\w.]+)/i)?.[1];
  if (procedure) return `${sqlCode ? `${sqlCode}: ` : ""}Undefined ${procedure.split(".").at(-1)}`;
  const http = value.match(/\b(?:HTTP\s*|status\s*)([45]\d\d)\b/i)?.[1];
  if (http) return `HTTP ${http}${sqlCode ? ` · ${sqlCode}` : ""}`;
  if (sqlCode) return `Virtuoso ${sqlCode}`;
  const head = value.split(/\r?\n|(?:SPARQL|SQL) query\s*:/i)[0]
    .replace(/\s+/g, " ").replace(/\s*:\s*$/, "").trim();
  return head.length > 66 ? `${head.slice(0, 63).trimEnd()}…` : head;
}

/** Gateway failures are typically transient; other errors remain diagnostic-only.
 * The retry callback is supplied by the request owner, never by this generic UI. */
export function isRetryableGatewayError(error: string): boolean {
  return /\b(?:HTTP\s*|status\s*)(?:502|503|504)\b/i.test(error) ||
    /\b(?:502|503|504)\s+(?:bad gateway|service unavailable|gateway time-?out)\b/i.test(error);
}

/** Shared error affordance: compact label, full diagnostic popover, and copy/check feedback.
 * Render in the same place as an existing inline error; errors remain selectable and accessible.
 */
export function ErrorDetails({ error, prefix, className, onRetry, verbatim = false, iconOnly = false, buttonVariant, buttonSize }: { error: string; prefix?: string; className?: string; onRetry?: () => void; verbatim?: boolean; iconOnly?: boolean; buttonVariant?: ComponentProps<typeof Button>["variant"]; buttonSize?: ComponentProps<typeof Button>["size"] }) {
  if (!error) return null;
  const summary = shortErrorName(error);
  // The prefix is part of the diagnostic context; do not discard it in the
  // details pane or clipboard (previously "Graph server" was lost on Copy).
  const fullDiagnostic = !verbatim && prefix && !error.trimStart().startsWith(`${prefix}:`)
    ? `${prefix}: ${error}` : error;
  return <Popover.Root>
    <Popover.Trigger aria-label={`Error details: ${prefix ? `${prefix}: ` : ""}${summary}`}
      data-slot={buttonVariant ? "button" : undefined}
      data-variant={buttonVariant}
      data-size={buttonSize}
      className={buttonVariant
        ? cn(buttonVariants({variant:buttonVariant,size:buttonSize??"icon-sm"}), "cursor-pointer text-destructive hover:bg-destructive/10 hover:text-destructive", className)
        : cn("inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-left text-xs text-destructive hover:bg-destructive/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", className)}>
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
      {!iconOnly && <span className="truncate">{prefix ? `${prefix}: ` : ""}{summary}</span>}
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner side="top" align="start" sideOffset={6} className="z-[220]">
        <Popover.Popup className="w-[min(36rem,calc(100vw-2rem))] rounded-lg border bg-popover p-3 text-popover-foreground shadow-xl outline-none">
          <div className="mb-2 flex items-start justify-between gap-2">
            <strong className="min-w-0 text-sm">{prefix ? `${prefix}: ${summary}` : summary}</strong>
            <ButtonGroup aria-label="Error actions" className="shrink-0 [&>span>button]:inline-flex [&>span>button]:items-center [&>span>button]:gap-1 [&>span>button]:rounded-md [&>span>button]:border [&>span>button]:border-input [&>span>button]:bg-background [&>span>button]:px-2 [&>span>button]:py-1 [&>span>button]:text-xs [&>span>button]:hover:bg-accent [&>span>button]:hover:text-accent-foreground">
              <span><CopyDiagnosticButton text={fullDiagnostic} className={COPY_DIAGNOSTIC_BUTTON_CLASS} /></span>
              {onRetry && (iconOnly || isRetryableGatewayError(error)) && <Button type="button" variant="outline" size="xs"
                onClick={onRetry} title="Retry this component only" aria-label="Retry this component only">
                <RotateCw className="size-3.5" aria-hidden="true" />Retry
              </Button>}
            </ButtonGroup>
          </div>
          <ScrollArea className="h-80 max-h-[50vh] rounded-md bg-muted/50"><pre className="max-w-[min(32rem,calc(100vw-4rem))] whitespace-pre-wrap break-all p-2 font-mono text-xs select-text">{fullDiagnostic}</pre></ScrollArea>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}
