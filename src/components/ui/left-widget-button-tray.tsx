"use client";

import { facetButtonFactory, completeFacetButton } from "@/components/ui/facet-button-factory";
import { WidgetButtonFactory } from "@/components/ui/widget-button-factory";
import { useRef, type ReactNode } from "react";
import { Ellipsis } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Every action registered with a left-widget hover tray is a labeled object.
 * Custom renderers (inspectors, XSLT provider controls) retain their own state;
 * for overflow, the manager delegates the menu action to the mounted renderer.
 */
export type LeftWidgetTrayAction = {
  id: string;
  label: string;
  icon: ReactNode;
  render?: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
  pressed?: boolean;
  when?: boolean;
  /** Allow a custom renderer to contain a compact group of controls. */
  wide?: boolean;
};
/** A capability built from only this widget's existing actions. No DOM clicks. */
export function facetTrayActions(actions: readonly LeftWidgetTrayAction[]) {
  const available = () => actions.filter(action => action.when !== false && action.render !== null && action.onSelect);
  return {
    list: () => available().map(({id,label,disabled}) => ({id,label,disabled: Boolean(disabled)})),
    press: (id: string): boolean => {
      const action=available().find(item=>item.id===id);
      if(!action || action.disabled) return false;
      action.onSelect?.();return true;
    },
  };
}
export type FacetTrayActions = ReturnType<typeof facetTrayActions>;
export function LeftWidgetButtonTray({ actions, threshold = 4, alwaysVisible = false }: {
  actions: LeftWidgetTrayAction[];
  /** Number of direct buttons before overflow; remainder live in the ellipsis. */
  threshold?: number;
  /** Use when the tray is embedded in a facet row rather than a hoverable header. */
  alwaysVisible?: boolean;
}) {
  const hosts = useRef(new Map<string, HTMLSpanElement>());
  // A null renderer without a selection handler is a placeholder, not an action.
  // Keep it out of both direct slots and overflow so it cannot create a blank gap.
  const available = actions.filter(action => action.when !== false && (action.render != null || Boolean(action.onSelect)));
  const actionIds = new Set(available.map(action => action.id));
  if (actionIds.size !== available.length) throw new Error("Duplicate left-widget tray action id");
  const directButtons = Math.max(0, threshold);
  const visible = available.slice(0, directButtons);
  const hidden = available.slice(directButtons);
  const button = (action: LeftWidgetTrayAction) => action.render ?? <Tooltip>
    <TooltipTrigger render={completeFacetButton(facetButtonFactory(action.icon), {
      "type":"button", "disabled":action.disabled, "onClick":action.onSelect,
      "aria-label":action.label, "aria-pressed":action.pressed, "title":action.label,
      "className": "disabled:opacity-30 " + (action.pressed ? "border-sky-300 bg-sky-100 text-sky-800 hover:bg-sky-100 hover:text-sky-800 dark:border-sky-700 dark:bg-sky-900/70 dark:text-sky-100 dark:hover:bg-sky-900/70 dark:hover:text-sky-100" : ""),
    })} />
    <TooltipContent>{action.label}</TooltipContent>
  </Tooltip>;
  return <WidgetButtonFactory grouped={false} dataLeftWidgetButtonTray
    iconButtons={[
      ...visible.map(action => <span key={action.id} data-tray-action={action.id}
        className={`inline-flex h-7 ${action.wide ? "w-auto px-1" : "w-7"} shrink-0 items-center justify-center ${alwaysVisible ? "opacity-100" : "opacity-0 transition-opacity group-hover/header:opacity-100 group-focus-within/header:opacity-100 has-[:focus-visible]:opacity-100"} [&>button]:!size-7 [&>button]:!min-h-7 [&>button]:!min-w-7 [&_[data-facet-tray-button]]:!size-7 [&_[data-facet-tray-button]]:!min-h-7 [&_[data-facet-tray-button]]:!min-w-7 ${!alwaysVisible&&(action.id==="inline"||action.id==="edit-derived")?"pointer-events-none group-hover/header:pointer-events-auto has-[:focus-visible]:pointer-events-auto":""}`}>{button(action)}</span>),
      ...(hidden.length > 0 ? [<span key="overflow" data-tray-action="overflow"
        className={`inline-flex shrink-0 ${alwaysVisible ? "opacity-100" : "opacity-0 transition-opacity group-hover/header:opacity-100 group-focus-within/header:opacity-100"}`}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{completeFacetButton(facetButtonFactory(<Ellipsis className="size-4" aria-hidden="true" />), {"type":"button", "aria-label":"More widget actions", "title":"More widget actions"})}</DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {hidden.map(action => <DropdownMenuItem key={action.id} disabled={action.disabled} onSelect={() => {
              if (action.onSelect) action.onSelect();
              else hosts.current.get(action.id)?.querySelector<HTMLButtonElement>("button")?.click();
            }} className="flex cursor-pointer items-center gap-2">
              <span className="inline-flex size-4 shrink-0 items-center justify-center">{action.icon}</span>
              <span>{action.label}</span>
            </DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>] : []),
    ]}
    after={hidden.map(action => <span key={`host-${action.id}`} ref={node => { if (node) hosts.current.set(action.id, node); else hosts.current.delete(action.id); }}
      className="pointer-events-none invisible fixed -left-[10000px] -top-[10000px]" aria-hidden="true">{button(action)}</span>)}
  />;
}
