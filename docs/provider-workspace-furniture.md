# Approved Perspective workspace furniture (stage 2)

The ordinary `mui:Provider` discovery, input shape eligibility and approval flow remain authoritative. A Perspective widget may opt into shared three-pane furniture by declaring all three IRIs:

```turtle
@prefix mui: <gttp://ggg.maestro.ecosys/ns/ui#> .
# On the existing mui:PerspectiveWidget:
# mui:workspaceLayout mui:ThreePaneLayout ;
# mui:centerPane mui:ResultsPane ;
# mui:rightPane mui:ProviderPane .
```

All three values must be present, compatible and unambiguous. With no furniture declaration, ordinary View behavior remains unchanged. Invalid declarations are excluded rather than silently executed in another layout. The physical third pane replaces the Record slot, honoring the existing Sheet pane order and initial sizes. Provider resize/page/selection state does not overwrite saved Browse state.

The right pane is the existing approved XSLT host. Its script obtains `window.MaestroProvider` and `api.getMountSignal('urn:maestro:component:view:provider')`. Unlike ordinary Perspectives, a furniture provider owns its population and receives an empty legacy `pageRows` parameter: it must publish its own complete ordered rows. Example:

```js
const api = window.MaestroProvider;
const signal = api.getMountSignal('urn:maestro:component:view:provider');
api.subscribeResultsPage(page => {
  // Render only page.rows, in the same order; react to selection/highlight.
  // The current page may initially be waiting or empty.
}, signal);
api.publishResults({complete:true,rows:[
  {uri:'urn:example:a',title:'Example A',score:0.85,color:'#2563eb'}
]}, signal);
```

The row contract supports distinct absolute RDF resource IRIs, title, optional finite score in [0,1], and optional six-digit hex color. The shared Results component displays the score without changing its numerical meaning. The `complete` flag is the provider's assertion of completeness, not a substitute for validating upstream evidence. The host does not sort or fetch additional results; pagination slices the already-published ordered collection. `publishResultsError(message,signal)` clears results and presents a failure; invalid publication likewise fails closed. `getResultsPage(signal)`, `subscribeResultsPage(listener,signal)` (returns unsubscribe), `selectResult(uri,signal)`, `highlightResult(uri,signal)` and `navigateQueryNode(nodeId,signal)` are available only for the current approved furniture mount. A blank URI clears selection/highlight. Navigation uses existing Query Tree relationship/root actions. No arbitrary FCT mutation or new query authority is exposed by the furniture channel.

Approval loss, changed query scope, cancellation and unmount discard the active furniture channel. No new application XState machine, appbar button, provider identity branch, endpoint or seed pipeline was introduced. Existing provider requests continue through the provider query bridge. Normal provider eligibility still waits for the existing live FCT page to settle before mounting. Pure configuration-focus navigation and the root-ranking cache policy will be addressed by the subsequent compiler/executor/provider stages.

## Manual browser smoke fixture

`tests/fixtures/provider-workspace-furniture.ttl` is deliberately **not** in the seed manifest. It contains synthetic data, not a real analytical provider. In a disposable personal graph, load that fixture into the existing SHACL Policies graph, approve the fixture provider through the ordinary workflow, and open a population matching its `schema:Person` input shape. Select **Furniture test (synthetic data)** in View > Perspectives. Test 31 published rows; change the page size and navigate pages, compare both panes, hover/select on either side, toggle/resize Query Tree, reorder/resize the workspace, cancel, leave or revoke approval, and Return to Browse. Verify that ordinary Views still have their existing layout. Remove the fixture afterward. The fixture itself is not production-seeded and will never be installed as an approved provider automatically.

The next stages will supply the actual Tensor compiler and executor, the shared Spider renderer and the Resemblance provider's Axis editor/vertex bindings. Stage 2 intentionally does not register a dummy Resemblance provider or claim that native semantic embeddings work.
