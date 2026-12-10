import { Slider as SliderPrimitive } from "radix-ui";
import type { ComponentProps } from "react";

/** Compact shadcn-style Radix slider. Radix Slider values are arrays. */
export function Slider({ className = "", thumbLabel, ...props }: ComponentProps<typeof SliderPrimitive.Root> & {thumbLabel?:(value:number,index:number)=>string}) {
  const thumbs = Math.max(1, props.value?.length ?? props.defaultValue?.length ?? 1);
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={`relative flex w-full touch-none select-none items-center data-[orientation=vertical]:h-full data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col ${className}`}
      {...props}
    >
      <SliderPrimitive.Track data-slot="slider-track" className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-secondary data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5">
        <SliderPrimitive.Range data-slot="slider-range" className="absolute bg-primary data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full" />
      </SliderPrimitive.Track>
      {Array.from({ length: thumbs }, (_, index) => (
        <SliderPrimitive.Thumb key={index} aria-valuetext={thumbLabel?.((props.value??props.defaultValue??[0])[index],index)} data-slot="slider-thumb" className="block size-3.5 rounded-full border border-primary/50 bg-background shadow-sm ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50">{thumbLabel&&<span aria-hidden="true" className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-sm">{thumbLabel((props.value??props.defaultValue??[0])[index],index)}</span>}</SliderPrimitive.Thumb>
      ))}
    </SliderPrimitive.Root>
  );
}
