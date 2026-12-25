import * as React from "react"
import { cn } from "cn"

/** shadcn/ui Button Group: joined controls, native focus/disabled states, no bespoke border wrapper.
 * https://ui.shadcn.com/docs/components/radix/button-group */
function ButtonGroup({ className, orientation = "horizontal", ...props }:
  React.ComponentProps<"div"> & { orientation?: "horizontal" | "vertical" }) {
  return (
    <div
      data-slot="button-group"
      role="group"
      data-orientation={orientation}
      className={cn(
        "flex w-fit items-stretch [&>*:not([data-base-ui-focus-guard]):not([data-type=outside]):not([aria-owns]):focus-visible]:relative [&>*:not([data-base-ui-focus-guard]):not([data-type=outside]):not([aria-owns]):focus-visible]:z-10",
        // Base UI inserts invisible focus guards as direct children while a
        // popup is open. Ignore those guards when identifying the first and
        // last controls, otherwise the first control loses its left radius.
        orientation === "horizontal"
          ? "[&>*:not(:nth-child(1_of_:not([data-base-ui-focus-guard],[data-type=outside],[aria-owns])))]:rounded-l-none [&>*:not(:nth-last-child(1_of_:not([data-base-ui-focus-guard],[data-type=outside],[aria-owns])))]:rounded-r-none [&>*:not(:nth-child(1_of_:not([data-base-ui-focus-guard],[data-type=outside],[aria-owns])))]:-ml-px"
          : "flex-col [&>*:not(:nth-child(1_of_:not([data-base-ui-focus-guard],[data-type=outside],[aria-owns])))]:rounded-t-none [&>*:not(:nth-last-child(1_of_:not([data-base-ui-focus-guard],[data-type=outside],[aria-owns])))]:rounded-b-none [&>*:not(:nth-child(1_of_:not([data-base-ui-focus-guard],[data-type=outside],[aria-owns])))]:-mt-px",
        className,
      )}
      {...props}
    />
  )
}

function ButtonGroupSeparator({ className, orientation = "vertical", ...props }:
  React.ComponentProps<"div"> & { orientation?: "horizontal" | "vertical" }) {
  return <div role="separator" aria-orientation={orientation} data-slot="button-group-separator"
    className={cn("self-stretch bg-border", orientation === "vertical" ? "w-px" : "h-px", className)} {...props} />
}

function ButtonGroupText({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="button-group-text" className={cn("flex items-center justify-center px-3 text-sm text-muted-foreground", className)} {...props} />
}

export { ButtonGroup, ButtonGroupSeparator, ButtonGroupText }
