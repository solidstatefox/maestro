/** A preview uses the selected normalization's exact scale-dependent formula.
 * Unknown extension entry points are deliberately not approximated. */
export function scalePreview(entry:string,distance:number,scale:number):number|undefined {
  if(!Number.isFinite(distance)||distance<0||!Number.isFinite(scale)||scale<=0)return undefined;
  const x=distance/scale;
  switch(entry){
    case 'normalization.linear':return Math.max(0,1-x);
    case 'normalization.reciprocal':return 1/(1+x);
    case 'normalization.exponential':return Math.exp(-x);
    case 'normalization.gaussian':return Math.exp(-(x**2));
    default:return undefined;
  }
}
export function scaleTicks(min:number,max:number){
  const count=Math.floor(max)-Math.ceil(min)+1;
  if(!Number.isFinite(count)||count<=0||count>2200||!Number.isFinite(max-min)||max<=min)return [];
  const stride=Math.max(1,Math.ceil((count-1)/6));
  return Array.from({length:count},(_,i)=>({exponent:Math.ceil(min)+i,label:i===0||i===count-1||(i%stride===0&&count-1-i>=stride),fraction:(Math.ceil(min)+i-min)/(max-min)}));
}
