declare module "function-plot" {
  export type FunctionPlotConfig = {
    target: HTMLElement; width?: number; height?: number;
    xAxis?: {domain?: number[];label?:string}; yAxis?: {domain?: number[];label?:string}; grid?: boolean; disableZoom?:boolean;
    data: Array<{fn:string; color?:string; graphType?:"polyline"|"interval"}>;
  };
  export default function functionPlot(config: FunctionPlotConfig): {meta:{margin?:{left?:number;top?:number};xScale?:(x:number)=>number;yScale?:(y:number)=>number}};
}
