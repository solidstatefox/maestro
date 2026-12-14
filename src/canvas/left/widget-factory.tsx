import type { ComponentPropsWithoutRef, ComponentPropsWithRef } from "react";

/**
 * Shared left-pane widget anatomy. This factory owns only the common shell
 * and list geometry; widget-specific data, state, events and item semantics
 * remain with the Categories, Personal facet and Graphs implementations.
 */
export function WidgetArticle({ children, className = "", ...props }: ComponentPropsWithRef<"article">) {
  return <article {...props} className={`flex min-w-0 flex-col ${className}`}>{children}</article>;
}

export function WidgetHeader({ children, className = "", ...props }: ComponentPropsWithoutRef<"header">) {
  return <header {...props} className={`group/header flex items-start justify-between gap-2 border-b px-2 py-2 ${className}`}>{children}</header>;
}

export function WidgetBody({ children, className = "", ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={`min-h-0 flex-1 overflow-auto p-2 ${className}`}>{children}</div>;
}

export function WidgetItems({ children, className = "", ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={`space-y-0.5 ${className}`}>{children}</div>;
}

export function WidgetItem({ children, className = "", ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={`flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-sm ${className}`}>{children}</div>;
}
