"use client";
import { cloneElement, type ReactElement, type ReactNode, type ComponentPropsWithRef } from "react";
import { cn } from "cn";

type TrayButton = ReactElement<ComponentPropsWithRef<"button">>;
/** Shared geometry and interaction styling for every left-widget icon button. */
export const facetTrayButtonClassName = "inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100";

/** The icon is the factory's only input. Existing callers complete the button. */
export function facetButtonFactory(icon: ReactNode): TrayButton {
  return <button type="button" data-facet-tray-button="true" className="size-7 shrink-0 rounded-md" style={{width:28,height:28,minWidth:28,minHeight:28,maxWidth:28,maxHeight:28}}>{icon}</button>;
}
/** Preserve caller props and styling, but never override the dimensional contract. */
export function completeFacetButton(button: TrayButton, props: ComponentPropsWithRef<"button">): TrayButton {
  return cloneElement(button,{...props,className:cn(props.className,button.props.className),style:{...props.style,...button.props.style}});
}
