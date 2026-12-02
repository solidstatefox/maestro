import {createActor,setup} from "xstate";
import {populationSourceToggleMutation,type PopulationSourceOffer} from "../population-source";
type Dependencies={offers:()=>readonly PopulationSourceOffer[];attributes:()=>Readonly<Record<string,string>>;commit:(attribute:string,value:string)=>void};
type Event={type:"TOGGLE_SOURCE";provider:string;source:string};
/** The canonical query holds mode state. This workspace-owned XState actor
 * authorizes and commits changes; no duplicated mode flag or invoked work. */
export function createPopulationSourceController(deps:Dependencies){
  const machine=setup({types:{} as {events:Event},actions:{toggle:({event})=>{
    const mutation=populationSourceToggleMutation(deps.offers(),event.provider,event.source,deps.attributes());
    if(mutation)deps.commit(mutation.attribute,mutation.value);
  }}}).createMachine({id:"population-source",initial:"authoring",states:{authoring:{on:{TOGGLE_SOURCE:{actions:"toggle"}}}}});
  const make=()=>createActor(machine);
  let actor:ReturnType<typeof make>|undefined;
  return {start(){if(!actor){actor=make();actor.start();}},stop(){actor?.stop();actor=undefined;},send(event:Event){actor?.send(event);}};
}
