import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { Slider } from "@/components/ui/slider";
import { ProviderDonutChart, type ProviderDonutChartProps } from "@/components/ui/provider-donut-chart";

export type ProviderSliderProps = {
  orientation?: "horizontal" | "vertical";
  min: number;
  max: number;
  step: number;
  value: number[];
  disabled?: boolean;
  "aria-label"?: string;
  onValueChange?: (value: number[]) => void;
  onValueCommit?: (value: number[]) => void;
};

/** Mount the application's shadcn Slider into provider-owned markup. */
export function mountProviderSlider(element: HTMLElement, props: ProviderSliderProps, signal: AbortSignal) {
  signal.throwIfAborted();
  const root = createRoot(element);
  let current = props.value;
  const render = () => root.render(createElement(Slider, {
    ...props,
    value: current,
    onValueChange: (next: number[]) => { current = next; render(); props.onValueChange?.(next); },
  }));
  render();
  // Deferred: abort can arrive while the host React tree is committing.
  signal.addEventListener("abort", () => setTimeout(() => root.unmount()), { once: true });
  return { setValue(next: number[]) { current = next; render(); } };
}

/** Mount the application's donut chart (shadcn Card and Chart) into provider-owned markup. */
export function mountProviderDonutChart(element: HTMLElement, props: ProviderDonutChartProps, signal: AbortSignal) {
  signal.throwIfAborted();
  const root = createRoot(element);
  root.render(createElement(ProviderDonutChart, props));
  signal.addEventListener("abort", () => setTimeout(() => root.unmount()), { once: true });
}
