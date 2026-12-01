import type {SpiderGeometry,SpiderSeries,SpiderVertex} from "./resemblance-presentation";
export type SpiderHit={series:SpiderSeries;vertex:SpiderVertex;x:number;y:number;order:number};
export const spiderXY=(angle:number,radius:number):[number,number]=>[180+112*radius*Math.sin(angle*Math.PI/180),180-112*radius*Math.cos(angle*Math.PI/180)];
const CELL=8;
const cell=(x:number,y:number)=>`${Math.floor(x/CELL)},${Math.floor(y/CELL)}`;
/** One index of ALL displayed vertices, not a sampling of the polygon. Exact
 * coincident vertices retain their separate identities in the keyboard list;
 * the foregrounded (or last painted) series wins a pointer tie as in SVG. */
export type SpiderHitGrid=Map<string,Map<string,SpiderHit>>;
export type SpiderPreparedLayout={paint:{key:string;points:string;dots:string;winners:string}[];grid:SpiderHitGrid};
export function buildSpiderHitGrid(series:readonly SpiderSeries[]):SpiderHitGrid {
  const grid=new Map<string,Map<string,SpiderHit>>();
  let order=0;
  for(const s of series)for(const vertex of s.vertices){
    const [x,y]=spiderXY(vertex.angle,vertex.displayRadius??vertex.radius),key=cell(x,y);
    let bucket=grid.get(key);if(!bucket)grid.set(key,bucket=new Map());
    // Compress only identical painted coordinates with identical hit radii,
    // per series; all original vertices still exist in the geometry.
    bucket.set(JSON.stringify([s.key,x,y,Boolean(vertex.winner)]),{series:s,vertex,x,y,order:order++});
  }
  return grid;
}
export function querySpiderHitGrid(grid:SpiderHitGrid,x:number,y:number,foreground:string|null,visible?:ReadonlySet<string>):SpiderHit|undefined {
    if(!Number.isFinite(x)||!Number.isFinite(y))return;
    let hit:SpiderHit|undefined,nearest=Infinity;
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      const bucket=grid.get(`${Math.floor(x/CELL)+dx},${Math.floor(y/CELL)+dy}`);if(!bucket)continue;
      for(const candidate of bucket.values()){
        if(visible&&!visible.has(candidate.series.key))continue;
        const r=candidate.series.key===foreground?5.5:candidate.vertex.winner||candidate.series.prototype?4:3;
        const distance=(candidate.x-x)**2+(candidate.y-y)**2;if(distance>r*r)continue;
        const priority=Number(candidate.series.key===foreground),previousPriority=Number(hit?.series.key===foreground);
        if(!hit||priority>previousPriority||priority===previousPriority&&(distance<nearest||distance===nearest&&candidate.order>hit.order)){
          hit=candidate;nearest=distance;
        }
      }
    }
    return hit;
}
export function createSpiderHitIndex(series:readonly SpiderSeries[]) {
  const grid=buildSpiderHitGrid(series);
  return (x:number,y:number,foreground:string|null)=>querySpiderHitGrid(grid,x,y,foreground);
}
export function prepareSpiderGeometry(geometry:SpiderGeometry):SpiderGeometry {
  const paint=geometry.series.map(s=>{const points=s.vertices.map(v=>spiderXY(v.angle,v.displayRadius??v.radius));const dots:string[]=[],winners:string[]=[];points.forEach(([x,y],i)=>(s.vertices[i].winner||s.prototype?winners:dots).push(`M${x},${y}h0`));return {key:s.key,points:points.map(p=>p.join(",")).join(" "),dots:dots.join(""),winners:winners.join("")};});
  return {...geometry,prepared:{paint,grid:buildSpiderHitGrid(geometry.series)}};
}
