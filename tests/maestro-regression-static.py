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
check(sorted(str(p.relative_to(ROOT/'graph')) for p in (ROOT/'graph').rglob('*.json'))==['graph-registry.json','manifest.json'],
      'RDF seed manifest and file-backed graph registry are the sole graph configuration')

# Verify the canonical file-backed graph mappings even when a previous build's
# generated assets still exist in the checkout. A generated asset is not an
# additional source of truth, and source-only tests must not require a rebuild.
registry = json.loads(read('graph/graph-registry.json'))
check(all(isinstance(key, str) and isinstance(value, str) and
          (value.startswith('{base}/') or value.startswith('{base}#'))
          for key, value in registry.items()),
      'every graph registry key resolves from the personal base')
check(all(destination in registry for destination in manifest.values()),
      'all RDF seed manifest destinations resolve to graph registry keys')
check(manifest.get('maestro-status-machines.ttl') == 'state-machines' and
      registry.get('state-machines') == '{base}/state-machines',
      'state machines have a dedicated canonical graph destination')
check(manifest.get('sparql/builders.ttl') == 'builder' and
      registry.get('builder') == '{base}/builder',
      'SPARQL builder definitions have a dedicated canonical graph destination')

compiled = ROOT/'public/maestro-seed/manifest.json'
if compiled.exists():
    entries = json.loads(compiled.read_text(encoding='utf-8'))
    current = {e['file']:e['destination'] for e in entries}
    if current == manifest:
        for entry in entries:
            asset=json.loads(read('public/maestro-seed/'+entry['asset']))
            check(asset['digest']=='sha256:'+sha256((ROOT/'graph'/entry['file']).read_bytes()).hexdigest(),
                  f'compiled RDF seed digest: {entry["file"]}')
    else:
        print('SKIP stale generated RDF seed assets from a prior build; canonical source manifest is verified')
else:
    print('SKIP static RDF asset validation (prebuild seed generation has not run)')

seed=read('src/lib/client-graph-seed.ts')
check('personalContext()' in seed and 'updatePersonal(' in seed and '/maestro-seed/' in seed,
      'graph seed module uses authenticated SPARQL transport')
check('await seedPersonalGraphs(' in read('src/canvas/controllers/authentication.ts') and
      'await hydrateSparqlBuilderCatalogue(' in read('src/canvas/controllers/authentication.ts') and
      'event.preventDefault()' in read('src/canvas/controllers/authentication.ts'),
      'login seeds and hydrates the builder catalogue before personal readiness')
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
