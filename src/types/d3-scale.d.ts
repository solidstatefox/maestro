declare module "d3-scale" {
  export function scaleLinear(): {
    domain(values:readonly number[]):{range(values:readonly number[]):(value:number)=>number};
  };
  export function scalePoint<T extends string>(): {
    domain(values:readonly T[]):{range(values:readonly number[]):(value:T)=>number|undefined};
  };
}
