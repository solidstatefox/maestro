"use client";
import { createElement } from "react";
import type { ComponentType, ReactNode } from "react";
import * as LucideIcons from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Base-36 OR identifier. Breadcrumbs and Query Tree use one bare LetterX per positional digit;
 * Configure retains SquareLetterX. The fallback is for Lucide releases without the glyph. */
export function OrUidIcon({ uid, bare = false, inheritColor = false }: { uid?: string; bare?: boolean; inheritColor?: boolean }) {
  if (!uid) return null;
  const letter = uid.toUpperCase();
  const glyphs = bare ? [...letter] : [letter];
  return <Tooltip><TooltipTrigger render={<span className={`inline-flex shrink-0 items-center justify-center ${inheritColor?"":"text-muted-foreground"}`} tabIndex={0} aria-label={`OR condition ${letter}`}>
    {glyphs.map((glyph, index) => {
      const key = `${bare ? "Letter" : "SquareLetter"}${glyph}`;
      const icon = (LucideIcons as unknown as Record<string, ComponentType<{ className?: string }>>)[key];
      return icon ? createElement(icon, { key: index, className: "size-3.5 shrink-0" }) :
      <svg key={index} className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" data-maestro-icon="true" strokeLinejoin="round">
        {!bare && <rect x="3" y="3" width="18" height="18" rx="2" />}
        <text x="12" y="16.5" textAnchor="middle" fill="currentColor" stroke="none" fontSize={glyph.length>2?8:glyph.length===2?10:13} fontWeight="600">{glyph}</text>
      </svg>;
    })}
  </span>} /><TooltipContent>{`OR condition ${letter}: bindings with the same identifier are alternatives`}</TooltipContent></Tooltip>;
}
export function OrUidLabel({ uid, children }: { uid?: string; children: ReactNode }) {
  if (!uid) return <>{children}</>;
  return <span data-or-uid={uid} className="inline-flex min-w-0 max-w-full items-center gap-1 align-middle">
    <OrUidIcon uid={uid}/><span className="min-w-0">{children}</span>
  </span>;
}
