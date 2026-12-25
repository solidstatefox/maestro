/** Shared Categories/Personal facet anatomy: selection, paging, and result spacing. */
import type { MouseEvent, ReactNode } from "react";
import { FACET_PAGINATION_CLASS, FACET_SELECTED_BOX_CLASS } from "@/canvas/left/facet-layout";
import { WidgetItems } from "@/canvas/left/widget-factory";

export function FacetWidgetSelected({ children }: { children: ReactNode }) {
  return <div className={FACET_SELECTED_BOX_CLASS}>{children}</div>;
}

export function FacetWidgetPagination({ page, pageCount, label, onPrevious, onNext }: {
  page: number;
  pageCount: number;
  label: ReactNode;
  onPrevious: () => void;
  onNext: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  if (pageCount <= 1) return null;
  return <div className={FACET_PAGINATION_CLASS}>
    <button type="button" className="rounded border px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40"
      onClick={onPrevious} disabled={page <= 0}>Previous</button>
    <span className="text-muted-foreground">{label}</span>
    <button type="button" className="rounded border px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40"
      onClick={onNext} disabled={page >= pageCount - 1}>Next</button>
  </div>;
}

export function FacetWidgetResults({ children }: { children: ReactNode }) {
  return <WidgetItems data-maestro-facet-rows="true">{children}</WidgetItems>;
}
