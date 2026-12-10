"use client";
import { cloneElement, type ReactElement, type ReactNode, type ComponentPropsWithRef } from "react";
import { cn } from "cn";

type TrayButton = ReactElement<ComponentPropsWithRef<"button">>;
/** Shared outer shell: geometry, typography, border, fill baseline and interaction styling.
 * Callers supply only their own inner content and any intentional state/fill treatment. */
export const facetTrayButtonClassName = "inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100";

/** The factory owns the outer button; its children remain caller-specific. */
/** Text-bearing toolbar actions share the tray visual language without
 * inheriting the icon-only button's fixed 28px width. */
export function facetButtonFactory(children: ReactNode, options: { content?: boolean } = {}): TrayButton {
  const content = options.content === true;
  return <button type="button" data-facet-tray-button="true"
    className={content
      ? "inline-flex h-8 w-auto min-w-0 shrink-0 items-center justify-center gap-1 rounded-md border border-input bg-background px-3 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      : facetTrayButtonClassName}
    style={content ? undefined : {width:28,height:28,minWidth:28,minHeight:28,maxWidth:28,maxHeight:28}}>{children}</button>;
}
/** Add action/accessibility props and state treatments without replacing the shared shell. */
/** Analyze grid headers use the same fixed square, borderless button shell for every header action. */
export const analysisHeaderButtonClassName = "inline-flex size-7 shrink-0 items-center justify-center rounded-none border-0 bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";
export function analysisHeaderButtonFactory(children: ReactNode): TrayButton {
  return <button type="button" data-maestro-analysis-header-button="true"
    className={analysisHeaderButtonClassName}
    style={{width:28,height:28,minWidth:28,minHeight:28,maxWidth:28,maxHeight:28}}>{children}</button>;
}
export function completeFacetButton(button: TrayButton, props: ComponentPropsWithRef<"button">): TrayButton {
  return cloneElement(button,{...props,className:cn(button.props.className,props.className),style:{...props.style,...button.props.style}});
}
