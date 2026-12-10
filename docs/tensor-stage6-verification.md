# Stage 6 — Resemblance verification and regression alignment

## Full automated milestone

Stage 5 R2 was installed successfully (230/230 Targeted tests, 27 test files, zero skips/failures, 66 generated RDF assets, TypeScript and production Next.js 16.4.0 build passed). The Stage 6 patch changes only tests, fixtures and this document, not application behavior. It aligns the pre-existing graph-registry and Query Tree structural assertions with the new, explicitly approved provider contracts. The existing compiler test file contains an integrated rank-to-Spider regression, so the normal Targeted profile automatically includes it without adding another test file.

Stage 6 installer defaults to **Full** for this milestone only. The ordinary package build still defaults to Targeted; `npm.cmd run build:full` is the periodic alignment command. Full runs each discovered Node/TS test file once in prebuild, plus the existing Python companion checks where available. Installer also checks the exact baseline, regenerates static seed assets, runs route typegen and tsc, builds, and rolls back only its changes on failure. Repository-specific CI workflow files and credentials are not in the source ZIP and are not replaced. Do not claim a complete Full verification until its log confirms success.

## Deterministic live smoke fixture (not a seeded provider or application dataset)

Use a disposable RDF graph at an endpoint you control. The fixture files are under `tests/fixtures/`:

- `tensor-resemblance-smoke.ttl`: 24 synthetic triples; import once into the empty named graph `urn:maestro:stage6:smoke`.
- `tensor-resemblance-smoke.rq`: equivalent SPARQL INSERT DATA; alternative to TTL import. Run only once against the empty disposable graph using the graph server's authorized update interface. Never use both imports or repeat an insert (blank nodes would be duplicated).
- `tensor-resemblance-smoke.xml`: canonical FCT authoring XML, with a placeholder SPARQL endpoint. Replace `https://example.org/sparql` with your own readable graph endpoint; do not include credentials in the URL.
- `tensor-resemblance-smoke.sparql.json`: captured SPARQL JSON response from independent RDFLib execution of the actual compiled query against the TTL fixture. Blank-node identifiers are relabeled deterministically within that response only. This is regression evidence, not a live Virtuoso result.

The authoring query uses a hard country constraint, exact RDF term identity for enrollment 25000 and endowment 100, one structural school feature, default weighted radial RMS and no specification penalties. A, B and C are eligible; D fails the hard constraint. Expected complete evidence is four rows (A one school, B two schools, C no school). B's two distinct child resources must never be combined into a perfect polygon.

| Root | Expected score | Reason |
| --- | --- | --- |
| A | 100% | Actual child matches both features |
| B | 29.2893218813% | Each of two real children matches one of two features; tied row maximum |
| C | 0% | Missing school, default MissingZero |
| D | excluded | Hard country constraint |

The independent capture is checked in the Stage 6 regression. The test compiles the XML, materializes the response, executes the complete ranking, publishes it through the real furniture channel, inspects both pages' geometry and child traces, confirms selection/highlight scope, checks pure-focus rank identity, rejects partial evidence and revokes the replaced mount. It does not mount React or contact Virtuoso.

## Windows/browser smoke run

1. Run the Full installer successfully. Start Maestro using `npm.cmd run start` (or `npm.cmd run dev` if you prefer). Connect to your personal graph server and wait for normal seeding/readiness. Load the fixture into a disposable graph as described above, on a graph server that the browser/proxy can read. Open the graph in Browse. Keep the personal store connected, as approval requires it.
2. To open the precise fixture query, from the repository root use PowerShell below (edit `$endpoint` and `$app` for your own installation):

```powershell
$endpoint = 'https://your-graph-server.example/sparql'
$app = 'http://localhost:3000/'
$q = (Get-Content -Raw -LiteralPath 'tests/fixtures/tensor-resemblance-smoke.xml').Trim().Replace('https://example.org/sparql', [System.Security.SecurityElement]::Escape($endpoint))
Start-Process ($app + '?q=' + [uri]::EscapeDataString($q))
```

3. Ordinary Browse should show A (the exact prototype constraints still apply in ordinary Browse). In View > Perspectives, approve Resemblance normally and select it. Expect the shared Filters/Configure + Results/Query Tree + Spider layout. The ranked population now contains A, B and C (not just the ordinary exact match). If the graph/server rejects the synthetic URNs, use an isolated Virtuoso instance supporting them; do not weaken application validation.
4. Set the existing Results page-size preference to two if available; otherwise use the ordinary available size. With page size two, first page is A/B and second page C. Check score values in both Results and geometry; no page-relative renormalization. Hover and select in both directions. Inspect B's two school vertices and child polygons; only one child wins; each child matches only one feature. C's missing-school evidence is not an invented RDF vertex.
5. Move focus to School using a vertex or Query Tree. The local Results list contains the three actual school blank nodes, with scores 100%, 29.2893%, 29.2893%; the Spider displays Enrollment and Endowment. Literal-only Enrollment focus retains the School tensor. Returning to the root restores its original university ranking and scores; a completed calculation may be reused only after fresh approval and matching scope. In the value Edit dialog's Axis tab, alter a weight, confirm Apply changes the live FCT, verify Cancel leaves it unchanged; change a prototype value to 5000, verify recalculation. Restore the fixture before other comparisons. Test History/bookmark/share restoration of the exact XML and Axis metadata (in the same account and graph).
6. Exercise Refresh, global Cancel during work, Browse/Analyze/provider switch, a different graph, logout, and provider approval revocation. Old results must not publish after supersession. A fresh approved mount should be necessary to resume. Return should restore the saved Browse context. Verify ordinary Spider, Sankey, Browse and Record still work normally.
7. Reduce Sheet evidence-row/comparison limits below this fixture's requirements; refresh. Expect a clear failure, not a partial ranking. Restore the settings. Test incomplete response rejection with controlled transport or the automated fixture test; never force a public endpoint into a timeout. Zero results should be an empty completed ranking, not an error, if evidence explicitly proves the empty population.
8. Record actual outcomes, console/network diagnostics and expected/observed scores; clean up only your disposable graph when finished. Do not clear a graph shared with other work.

## Remaining boundaries

Live Virtuoso, React/browser interactions, XSLT/Saxon execution and actual SHACL discovery/approval are not proven by the independent SPARQL engine or mock transport tests. Stage 5 restrictions remain: scored blank-node roots cannot currently publish in URI-only Results, unresolved scores prevent full rank publication, URI-derived titles, structured operands require codecs, native/remote semantic metrics require a verified trusted adapter, and unsupported complex FCT constraints fail closed. These are known boundaries, not passed release checks. Full source verification and live smoke are independent signoff criteria. No new global mode, state machine, API or migration was added.
