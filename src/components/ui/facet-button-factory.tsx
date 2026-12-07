"use client";
import { cloneElement, type ReactElement, type ReactNode, type ComponentPropsWithRef } from "react";
import { cn } from "cn";

type TrayButton = ReactElement<ComponentPropsWithRef<"button">>;
/** Shared outer shell: geometry, typography, border, fill baseline and interaction styling.
 * Callers supply only their own inner content and any intentional state/fill treatment. */
export const facetTrayButtonClassName = "inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100";

/** The factory owns the outer button; its children remain caller-specific. */
export function facetButtonFactory(children: ReactNode): TrayButton {
  return <button type="button" data-facet-tray-button="true" className={facetTrayButtonClassName} style={{width:28,height:28,minWidth:28,minHeight:28,maxWidth:28,maxHeight:28}}>{children}</button>;
}
/** Add action/accessibility props and state treatments without replacing the shared shell. */
export function completeFacetButton(button: TrayButton, props: ComponentPropsWithRef<"button">): TrayButton {
  return cloneElement(button,{...props,className:cn(button.props.className,props.className),style:{...props.style,...button.props.style}});
}
