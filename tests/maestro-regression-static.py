"""Source-only architectural checks for Maestro.

Run as an optional Python test (Node/tsx tests do not require Python). Generated
assets are verified when present, after the normal build seed preparation step.
"""
from pathlib import Path
from hashlib import sha256
import json
import re

ROOT = Path(__file__).resolve().parents[1]
read = lambda relative: (ROOT / relative).read_text(encoding='utf-8')

def check(condition, description):
    assert condition, description
    print('PASS', description)

routes = sorted(p.relative_to(ROOT/'src/app/proxy/api').as_posix()
                for p in (ROOT/'src/app/proxy/api').rglob('route.ts'))
check(routes == ['fct/route.ts','service/route.ts','sparql/route.ts'],
      'exactly three proxy routes, with query events under service and URI observations in FCT')
service = read('src/app/proxy/api/service/route.ts')
openapi = read('src/lib/openapi-registry.ts')
for operation in ('courtesyGraphServers', 'subscribeQueryEvents'):
    check(operation in service and operation in openapi,
          f'local OpenAPI service registers {operation}')
check('recordUriObservations' not in service and 'recordUriObservations' not in openapi,
      'URI observation service operation removed')
check('recordUriObservations' in read('src/app/proxy/api/fct/route.ts'),
      'FCT proxy owns URI observation writes')
manifest = json.loads(read('graph/manifest.json'))
check(bool(manifest) and len(manifest)==len(set(manifest)), 'unique RDF seed manifest entries')
for file, destination in manifest.items():
    check((ROOT/'graph'/file).is_file() and isinstance(destination, str) and destination,
          f'graph seed source and destination: {file}')
check(not (ROOT/'graph/kinds/provider.json').exists(), 'no generated Kinds JSON provider')
graph_json = sorted(str(p.relative_to(ROOT/'graph')) for p in (ROOT/'graph').rglob('*.json'))
check(graph_json in (['manifest.json'], ['digests.json','manifest.json']),
      'RDF source manifest and generated archive digest manifest are the only JSON graph configuration')

# Verify the canonical graph IRI templates are declared in TypeScript.
constants = read('src/constants.ts')
check('export const GRAPH_IRI' in constants and 'export function resolveGraph' in constants,
      'canonical named-graph IRI templates are TypeScript constants')
check(not (ROOT/'graph/graph-registry.json').exists(),
      'legacy JSON named-graph registry removed')
check(manifest.get('maestro-status-machines.ttl') == 'state-machines' and
      'state-machines' in constants,
      'state machines retain their dedicated canonical graph destination')
check(manifest.get('builder/sparql/builders.ttl') == 'builder' and
      'builder' in constants,
      'SPARQL builder definitions retain their dedicated graph destination')

digest_path = ROOT/'graph/digests.json'
if digest_path.exists():
    digest_manifest = json.loads(digest_path.read_text(encoding='utf-8'))
    archives = digest_manifest.get('archives', {})
    expected = {
        'builder.tar.gz','graphs.tar.gz','ontology/cache.tar.gz','otc/transcoders.tar.gz',
        'shacl/policies.tar.gz','state-machines.tar.gz','tensor.tar.gz'
    }
    check(set(archives) == expected, 'generated graph digest manifest lists the seven canonical archive URLs')
    for name, record in archives.items():
        archive = ROOT/'graph'/name
        check(archive.is_file() and record['digest'] == 'sha256:'+sha256(archive.read_bytes()).hexdigest(),
              f'generated graph archive digest: {name}')
else:
    print('SKIP graph archive byte validation (predev or prebuild generation has not run)')

seed=read('src/lib/client-graph-seed.ts')
check('initializeBrowserGraphAssets' in seed and 'readBrowserSeedTriples' in seed and
      'updatePersonal(' not in seed and 'seedPersonalGraphs' not in seed and 'cache:"no-cache"' in seed,
      'browser RDF assets remain local-only and contain no personal graph writes')
sinks=read('src/lib/ods-briefcase-client.ts')
route=read('src/app/proxy/api/service/route.ts')
check('briefcase.collection.create' in sinks and 'virt:rdf_graph' in sinks and
      'briefcase.resource.store' in sinks and 'RdfSink:VerifyIngestion' in sinks and
      'INSERT DATA' not in sinks and 'DELETE DATA' not in sinks and 'CLEAR GRAPH' not in sinks and
      'form.set("content", content)' in route and 'Invalid base64 Briefcase' not in route,
      'personal graphs are configured and ingested through WebDAV RDF Upload Folders')
check('await provisionGraphSeedSinks(session,attempt.signal)' in read('src/canvas/controllers/authentication.ts') and
      'await hydrateSparqlBuilderCatalogue(' in read('src/canvas/controllers/authentication.ts') and
      'event.preventDefault()' in read('src/canvas/controllers/authentication.ts'),
      'login provisions RDF Sinks before hydrating the builder catalogue')
check('SELECT DISTINCT ?provider ?kind ?pattern' in read('src/lib/client-kinds.ts'),
      'Kinds are discovered through provider RDF, not a TypeScript registry')
check('RIBBON_ENTRY_FROM_BROWSE' in read('src/lib/app-lifecycle/operations.ts'),
      'Browse return context remains XState-owned')
check('createMachine' in read('src/lib/app-lifecycle/root-breadcrumb.ts'),
      'root breadcrumb uses the XState controller')
check('const searchInputGroup = (' in read('src/canvas/utils/workspace-controller.tsx'),
      'root breadcrumb shares one editor')
autocomplete = read('src/lib/uri-autocomplete-query.ts')
check('bif:contains' in autocomplete and 'buildTextSearch' in autocomplete and
      'buildResourceRank' in autocomplete,
      'root autocomplete delegates matching and rank to the typed SPARQL builder')
check('hasExplicitPersonalUpdateTemplates(structure)' in read('src/app/proxy/api/sparql/route.ts') and
      'updatePersonalSparql(' not in read('src/app/proxy/api/sparql/route.ts'),
      'personal SPARQL updates require explicit named graph templates')
check('machine?.targetClasses instanceof Set' in read('src/lib/client-status-reads.ts'),
      'Record status projection rejects malformed machine definitions safely')
check('observationOperation' in read('src/app/proxy/api/sparql/route.ts') and
      'statusTransitionUpdate' in read('src/app/proxy/api/sparql/route.ts') and
      'recordLocatedPage' in read('src/app/proxy/api/sparql/route.ts'),
      'Record observations and status updates are constructed by the proxy')
check('writePersonalObservationOperation' in read('src/lib/client-status-writes.ts') and
      'updatePersonal(' not in read('src/lib/client-status-writes.ts') and
      'statusTransitionUpdate' not in read('src/lib/client-status-writes.ts'),
      'browser sends typed Record status intents without SPARQL updates')
check('recordGraphServerStatusBatch' in read('src/app/proxy/api/sparql/route.ts') and
      'writePersonalObservationOperation' in read('src/lib/client-graph-server-status-history.ts') and
      'updatePersonal(' not in read('src/lib/client-graph-server-status-history.ts'),
      'graph-server health observations are proxy-owned')
check('state: "preparing" | "queued" | "active"' in read('src/lib/client-query-cache.ts'),
      'proxy request preparation is not mislabeled as a queued request')
scripts = json.loads(read('package.json'))['scripts']
check(scripts['test'] == 'node tools/run-tests.mjs' and
      scripts['test:targeted'] == 'node tools/run-tests.mjs --profile Targeted' and
      scripts['build:targeted'] == 'node tools/build-with-profile.mjs Targeted' and
      scripts['build:full'] == 'node tools/build-with-profile.mjs Full' and
      'npm run test' not in scripts['prebuild'],
      'production build and regression scripts preserve explicit targeted and full profiles')
print('Maestro static source checks passed.')
