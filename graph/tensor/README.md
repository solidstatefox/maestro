# Maestro Tensor registry — integrated Stage 1 (0.3.0)

Integrated registry and local kernels. The live Query Tree, Axis editor, Sankey acquisition and Resemblance executor are unchanged. No dedicated Tensor actor or mode is introduced.

## Integration

The ZIP is rooted at `graph/tensor/` relative to the Maestro repository root. It uses the existing Maestro `mui:` namespace, `gttp://ggg.maestro.ecosys/ns/ui#`, verified against `graph/maestro-ui-ontology.ttl` on the public repository's `main` branch. The scheme spelling is intentional. The public `graph/manifest.json` maps relative TTL paths to logical graph keys; `graph/graph-registry.json` maps keys to graph URI templates. This seed proposes a dedicated logical key `tensor` (`{base}/tensor`).

The two seed fragments are merged into the existing root `graph/manifest.json` and `graph/graph-registry.json`; those files remain the sole graph configuration. Distributed anonymous parameter, SHACL shape and list nodes use stable named IRIs derived from their owner/path so the existing managed-slot seeder can replace their definitions without accumulating blank nodes on repeated imports. Personal extensions may still use blank nodes. Shapes are registry validation shapes, not UI provider declarations. Load them explicitly as validation shapes, separate from the data union when validating.

## Ownership and execution contract

- Axis: comparison IRI + immutable version, normalization IRI + version, parameters, four specification penalty strengths and adequacy threshold, and missing policy. Distance and normalization never own feature importance.
- Feature: importance is a finite nonnegative number; zero excludes the feature from scoring. The local polygon must have positive active total weight.
- Polygon: aggregation IRI + version. Weighted radial RMS is the default; arithmetic mean is the white paper alternative. Minimum and geometric mean are proposed extensions.
- The FCT root remains the prototype and ranking root. Local child scores propagate up the correlated tree. No re-rooting on view relocation.
- Feature correspondence is fixed: compare every eligible same-predicate prototype/candidate pair, independently max-pool each prototype row; shared winners are permitted. Angular subdivision visualizes the expansion and is not an input to numerical scoring. There are deliberately no correspondence or interpolation function declarations or selectors.
- The specification matrix is one fixed formula in this release, not four interchangeable algorithms. Its strengths default to zero, with proposed threshold 0.5. Semantic excess uses column maxima from the same directed comparison matrix, not a reverse metric call. The specification function is declared for discovery/versioning, not as a user-selectable alternative in this seed.

## Catalog and safety

`tensorImplementationStatus` distinguishes `TensorProposed` (intended implementation contract) and `TensorDeferred` (requires additional graph or recursive execution work). **Neither status means executable.** The runtime must resolve a vetted entry-point key, exact function/implementation version, parameter schema, compatible input/output contracts and current backend prerequisites. RDF is data, not code: the human-readable `tensorFormula` and `tensorDomain` are not evaluated. External definitions must not override trusted built-in identities or dispatch arbitrary JS/SPARQL/services. A discovered function is eligible only after its implementation is actually registered and available; missing kernels must not silently fall back. Built-in seed discovery must not depend on personal graph login.

Normalization maps scalar outputs to [0,1]. Identity only accepts already-normalized closeness; signed cosine uses signed-unit normalization; unbounded dot product requires explicit bounds via bounded-similarity normalization. Default linear normalization has a required positive `scale` with no arbitrary global default; users supply units-consistent scales. Parameters without `sh:defaultValue` require an explicit value. `sh:defaultValue` is a declaration, not an automatic SHACL mutation. The resolver validates parameter values and cross-parameter constraints (e.g. upper > lower) as well as RDF metadata. Missing policies are proposed contracts; timeouts, malformed inputs, unavailable metrics and incomplete acquisition are failures, never confirmed empty evidence. The default zero policy applies to complete empty candidate sets only.

## Extend the registry

Add a unique RDF function IRI and version with explicit type, family, typed input/output, description, formula, domain, implementation reference, optional parameter declarations and compatible default normalization. A new function can reference an existing approved implementation, or a new kernel key can be registered in the subsequent code patch. Do not reuse an immutable IRI/version for changed semantics. A new profile may use a separately declared normalization with a different default scale. `examples/enrollment-profile.ttl` demonstrates this pattern; it is deliberately excluded from the seed manifest. The registry validates a complete catalog union before exposing functions. `discover.rq` illustrates catalog retrieval, not eligibility or execution authorization.

## Verification

See `VALIDATION.txt` for the checks performed on these assets. The runtime uses the existing browser-compatible SHACL Core engine. Full engine and application tests require the locked project dependencies; see the patch verification report.

## Semantic text distance (0.2.0)

One selectable comparison, `mui:SemanticTextDistance`, composes `mui:VirtuosoTextEmbedding` with an existing vector metric (CosineDistance, ManhattanDistance or EuclideanDistance). The embedding declaration is discoverable as its own function family, not a selectable distance. The `model` parameter has no fixed default: discover authorized model names from the selected endpoint; `granite-384-local` is a documented example, not a guaranteed installed model. `vectorMetric` is an RDF IRI choice, defaults to cosine, and references existing definitions rather than duplicate kernels. The runtime must pin the selected metric version, embedding function version, model revision/fingerprint and preprocessing in the comparison context and trace. The default normalization is the existing linear normalization with explicit positive scale; for native-equivalent scoring use scale 2 for cosine and reciprocal scale 1 for L1/L2. These are suggestions, not additional normalization functions or automatic settings.

The named-model SQL wrappers are documented at https://www.openlinksw.com/virtuoso/docs/vector-index/embedding-models/ and https://www.openlinksw.com/virtuoso/docs/vector-index/api-reference/. The composite and verified adapter contract are implemented. A concrete native Virtuoso SPARQL embedding transport is not verified or enabled. The SQL operations are documentary metadata only; no SQL/DBA access is implied. Probe actual SPARQL transport, privileges, model selection, returned vector representation, dimensions and batching before enabling this function. If native pairwise distance cannot be used, reuse the existing local vector kernel only if embeddings are successfully acquired through an authorized adapter; do not silently substitute another model or lexical comparison. Indexed `bif:vector_search` and `bif:knnSimilar` are not used for exact pairwise tensor comparison.

Batch and deduplicate texts within the same endpoint, authorization, model revision and preprocessing scope; preserve RDF identities and candidate correlations. Cache vectors only within the authorized scope and respect existing memory/time limits. Remote models can transmit RDF text outside the selected graph server: require explicit authorization, do not expose secrets in RDF or traces, and do not automatically select an external provider. No live embedding model was called in this revision.

## Predicate similarity (0.3.0)

Relation Agreement and bounded RuleAlign use the existing `properties-synset` compiler and proxy. An explicit `compare-predicate` view attribute requests a complete single pair; the existing ranked retrieval remains unchanged. The registry's pairwise API is `compare(a,b,metadata?)`, with execution transport supplied by the approved consumer. The Synset dialog derives its algorithm list from the registry and uses its existing actor and operational settings.

The shared runtime is in `src/lib/tensor/`. Forty-three local kernels are executable; the predicate adapters require an authorized FCT scope and RuleAlign requires the existing BI witness. Graph acquisition and recursive functions remain deferred. The native Virtuoso embedding transport must be established before enabling semantic text distance in an application consumer.
