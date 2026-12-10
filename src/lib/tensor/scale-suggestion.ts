/** Numeric RHS is a reference magnitude, not a global distance bound. */
export function suggestedDistanceScale(values:readonly number[]):number|undefined {
  const magnitude=values.reduce((m,v)=>Number.isFinite(v)?Math.max(m,Math.abs(v)):m,0);
  if(!magnitude)return undefined;
  const scale=10**Math.floor(Math.log10(magnitude));
  return scale>0&&Number.isFinite(scale)?scale:undefined;
}
export function scaleExponent(scale:number,base:number):number { return Math.log(scale)/Math.log(base); }
export function scaleFromExponent(exponent:number,base:number):number { return base**exponent; }
/** Bounds are exponents for an editing window, not validation constraints on scale. */
export function distanceScaleRange(values:readonly number[],current:number,base=10){
  if(!Number.isFinite(base)||base<=1)return undefined;
  const magnitude=values.reduce((m,v)=>Number.isFinite(v)?Math.max(m,Math.abs(v)):m,0);
  const positive=Number.isFinite(current)&&current>0?current:undefined;
  const center=Math.floor(scaleExponent(magnitude||positive||1,base));
  const exponent=scaleExponent(positive??(magnitude||1),base);
  const min=Math.max(Math.ceil(scaleExponent(Number.MIN_VALUE,base)),Math.min(center-2,Math.floor(exponent)));
  const max=Math.min(Math.floor(scaleExponent(Number.MAX_VALUE,base)),Math.max(center+2,Math.ceil(exponent)));
  if(!Number.isFinite(min)||!Number.isFinite(max)||max<=min)return undefined;
  return {min,max,step:0.01,value:Math.max(min,Math.min(max,exponent))};
}
