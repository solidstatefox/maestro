"use client";

// Layout and geometry follow ReUI c-chart-20, "Donut Center Stats" (MIT): https://reui.io/components/chart/c-chart-20
import { Label, Pie, PieChart } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";

export type DonutSlice = { key: string; label: string; value: number; color: string; selected?: boolean };
export type ProviderDonutChartProps = {
  title: string;
  description?: string;
  centerLabel: string;
  slices: DonutSlice[];
  onSelect?: (key: string) => void;
};

export function ProviderDonutChart({ title, description, centerLabel, slices, onSelect }: ProviderDonutChartProps) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const anySelected = slices.some(slice => slice.selected);
  const opacity = (slice: DonutSlice) => !anySelected || slice.selected ? 1 : 0.35;
  const config: ChartConfig = Object.fromEntries(slices.map(slice => [slice.label, { label: slice.label, color: slice.color }]));
  const data = slices.map(slice => ({ ...slice, fill: slice.color, fillOpacity: opacity(slice) }));
  return (
    <Card className="mx-auto w-full max-w-xs">
      <CardHeader className="items-center pb-0">
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="flex-1 pb-0">
        <ChartContainer config={config} className="mx-auto aspect-square max-h-[280px]">
          <PieChart accessibilityLayer>
            <ChartTooltip content={<ChartTooltipContent className="min-w-40 gap-2.5" hideLabel />} />
            <Pie data={data} dataKey="value" nameKey="label" innerRadius={60} cornerRadius={5} paddingAngle={3}
              stroke="var(--background)" strokeWidth={3} className="cursor-pointer"
              onClick={(_, index) => { const slice = data[index]; if (slice) onSelect?.(slice.key); }}>
              <Label content={({ viewBox }) => viewBox && "cx" in viewBox && "cy" in viewBox ? (
                <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                  <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-3xl font-bold tabular-nums">
                    {total.toLocaleString()}
                  </tspan>
                  <tspan x={viewBox.cx} y={(viewBox.cy || 0) + 22} className="fill-muted-foreground text-xs">
                    {centerLabel}
                  </tspan>
                </text>
              ) : null} />
            </Pie>
          </PieChart>
        </ChartContainer>
        <ul className="flex flex-wrap justify-center gap-x-3 gap-y-1 pb-4 text-xs">
          {slices.map(slice => (
            <li key={slice.key}>
              <button type="button" aria-pressed={!!slice.selected} disabled={!slice.value && !slice.selected}
                onClick={() => onSelect?.(slice.key)}
                className="flex items-center gap-1.5 rounded px-1 hover:bg-accent disabled:opacity-40 aria-pressed:bg-muted aria-pressed:font-semibold">
                <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ backgroundColor: slice.color }} />
                {slice.label}
                <span className="tabular-nums text-muted-foreground">{slice.value.toLocaleString()}</span>
              </button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
