"use client";
import { ScrollArea as Primitive } from "@base-ui/react/scroll-area";
import type { ComponentProps } from "react";

/** shadcn Base UI Scroll Area, scoped to consumers requesting this variant. */
export function ScrollArea({className="",children,...props}:ComponentProps<typeof Primitive.Root>){
  return <Primitive.Root data-slot="scroll-area" className={`relative min-h-0 min-w-0 overflow-hidden ${className}`} {...props}>
    <Primitive.Viewport data-slot="scroll-area-viewport" className="size-full rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Primitive.Content className="min-w-full w-max">{children}</Primitive.Content>
    </Primitive.Viewport>
    <ScrollBar/><ScrollBar orientation="horizontal"/><Primitive.Corner className="bg-background"/>
  </Primitive.Root>;
}
export function ScrollBar({orientation="vertical",className="",...props}:ComponentProps<typeof Primitive.Scrollbar>){
  return <Primitive.Scrollbar data-slot="scroll-area-scrollbar" orientation={orientation} className={`flex touch-none select-none p-px data-[orientation=vertical]:w-2.5 data-[orientation=horizontal]:h-2.5 data-[orientation=horizontal]:flex-col ${className}`} {...props}>
    <Primitive.Thumb data-slot="scroll-area-thumb" className="relative flex-1 rounded-full bg-muted-foreground/50"/>
  </Primitive.Scrollbar>;
}
