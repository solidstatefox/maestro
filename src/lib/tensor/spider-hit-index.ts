import type {SpiderSeries,SpiderVertex} from "./resemblance-presentation";
export type SpiderHit={series:SpiderSeries;vertex:SpiderVertex;x:number;y:number;order:number};
export const spiderXY=(angle:number,radius:number):[number,number]=>[180+112*radius*Math.sin(angle*Math.PI/180),180-112*radius*Math.cos(angle*Math.PI/180)];
const CELL=8;
const cell=(x:number,y:number)=>`${Math.floor(x/CELL)},${Math.floor(y/CELL)}`;
/** One index of ALL displayed vertices, not a sampling of the polygon. Exact
 * coincident vertices retain their separate identities in the keyboard list;
 * the foregrounded (or last painted) series wins a pointer tie as in SVG. */
export function createSpiderHitIndex(series:readonly SpiderSeries[]) {
  const grid=new Map<string,Map<string,SpiderHit>>();
  let order=0;
  for(const s of series)for(const vertex of s.vertices){
    const [x,y]=spiderXY(vertex.angle,vertex.displayRadius??vertex.radius),key=cell(x,y);
    let bucket=grid.get(key);if(!bucket)grid.set(key,bucket=new Map());
    // Compress only identical painted coordinates with identical hit radii,
    // per series; all original vertices still exist in the geometry.
    bucket.set(JSON.stringify([s.key,x,y,Boolean(vertex.winner)]),{series:s,vertex,x,y,order:order++});
  }
  return (x:number,y:number,foreground:string|null):SpiderHit|undefined=>{
    if(!Number.isFinite(x)||!Number.isFinite(y))return;
    let hit:SpiderHit|undefined,nearest=Infinity;
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
      const bucket=grid.get(`${Math.floor(x/CELL)+dx},${Math.floor(y/CELL)+dy}`);if(!bucket)continue;
      for(const candidate of bucket.values()){
        const r=candidate.series.key===foreground?5.5:candidate.vertex.winner||candidate.series.prototype?4:3;
        const distance=(candidate.x-x)**2+(candidate.y-y)**2;if(distance>r*r)continue;
        const priority=Number(candidate.series.key===foreground),previousPriority=Number(hit?.series.key===foreground);
        if(!hit||priority>previousPriority||priority===previousPriority&&(distance<nearest||distance===nearest&&candidate.order>hit.order)){
          hit=candidate;nearest=distance;
        }
      }
    }
    return hit;
  };
}
