const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

test('authenticated reconciliation provisions RDF Sinks in parallel, then hydrates the dependent builder catalogue',()=>{
 const source=fs.readFileSync('src/canvas/controllers/authentication.ts','utf8');
 const start=source.indexOf('browserLog.info("session.reconcile.started"');
 const end=source.indexOf('if(attempt.signal.aborted)return false;',start);
 assert.ok(start>=0&&end>start,'reconciliation sequence must be present');
 const sequence=source.slice(start,end);
 const join=sequence.indexOf('const [seedState,completeBindings,refreshedKinds,entries]=await Promise.all([');
 const joinEnd=sequence.indexOf(']);',join);
 const provision=sequence.indexOf('provisionGraphSeedSinks(session,attempt.signal)');
 const bootstrap=sequence.indexOf('refreshAuthBootstrap(session,attempt.signal,{apply:false})');
 const kinds=sequence.indexOf('loadMaestroKinds(attempt.signal,"personal-initialization",{apply:false})');
 const servers=sequence.indexOf('listPersonalGraphServers(attempt.signal,"personal-initialization")');
 const catalogue=sequence.indexOf('await hydrateSparqlBuilderCatalogue(attempt.signal)');
 assert.ok(join>=0&&joinEnd>join,'parallel reconciliation group must have a join point');
 for(const [name,index] of Object.entries({provision,bootstrap,kinds,servers})){
  assert.ok(index>join, name+' must be an operand of the parallel reconciliation group');
  assert.ok(index<catalogue, name+' must complete before catalogue hydration');
 }
 assert.ok(catalogue>joinEnd,'catalogue hydration must occur after the parallel group joins');
 assert.ok(catalogue>provision&&catalogue>bootstrap&&catalogue>kinds&&catalogue>servers,
  'builder catalogue hydration must follow the parallel-group join');
 const abortGuard=sequence.indexOf('if(attempt.signal.aborted)return false;',joinEnd);
 assert.ok(abortGuard>joinEnd&&abortGuard<catalogue,
  'cancelled reconciliation must stop after the parallel join and before catalogue hydration');
 assert.ok(sequence.indexOf('if(seedState.changedGraphs.length)')<catalogue,
  'seed synchronization result must be observed before catalogue hydration');
});
