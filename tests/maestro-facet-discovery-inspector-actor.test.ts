import test from 'node:test';
import assert from 'node:assert/strict';
import {createMaestroProviderDiscoveryController, selectProviderMatches, type FacetDiscoveryQuery} from '../src/lib/app-lifecycle/providers';
const query:FacetDiscoveryQuery={id:'numeric',label:'mui:Provider Numeric SPARQL',query:'SELECT ?provider WHERE {}',addr:'urn:personal/query@https://example.org/sparql-auth'};
test('discovery diagnostics are request-scoped, survive negative evidence, and grant no provider authority',()=>{
  const controller=createMaestroProviderDiscoveryController();controller.start();
  try {
    const start=(key:string)=>controller.send({type:'DISCOVERY_STARTED',requestKey:key,applicabilityKey:key,evidenceKey:'{}'});
    const observe=(key:string)=>controller.send({type:'DISCOVERY_QUERY',requestKey:key,query});
    start('a');observe('a');observe('a');
    assert.deepEqual(controller.getSnapshot().context.discoveryQueries,[query]);
    controller.send({type:'DISCOVERY_RESOLVED',requestKey:'a',matches:{numeric:[],temporal:[],tags:[]},evidenceKey:'{}'});
    assert.equal(selectProviderMatches(controller.getSnapshot(),'a','a').phase,'empty');
    assert.deepEqual(controller.getSnapshot().context.discoveryQueries,[query]);
    assert.deepEqual(selectProviderMatches(controller.getSnapshot(),'a','a').numeric,[]);
    start('b');observe('a');assert.deepEqual(controller.getSnapshot().context.discoveryQueries,[]);
    observe('b');controller.send({type:'DISCOVERY_FAILED',requestKey:'b',error:'HTTP 500'});
    assert.deepEqual(controller.getSnapshot().context.discoveryQueries,[query]);
    controller.send({type:'DISCOVERY_INACTIVE'});observe('b');assert.deepEqual(controller.getSnapshot().context.discoveryQueries,[]);
  } finally {controller.stop();}
});
