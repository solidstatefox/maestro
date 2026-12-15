# Record property context-menu TODO queue

**Status:** Queued for a future build; not implemented in the current build.
**Branch:** `todo/record-context-menu-20261214`

## Item 1 — Add property-facet actions to the Record property context menu

Update the property context menu in the Record view. At the very top, add a grouped pair of actions, each with a funnel icon:

1. **Add** — add the selected RDF property as a facet to the current live query. Preserve the current live query and its existing constraints; this action adds the facet rather than replacing or resetting the query.
2. **Add to new** — add the selected RDF property as a facet to a new live query. This preserves the existing behavior currently associated with adding a property facet.

Place these two actions in one menu group. Follow that group with a separator. Render all items that are currently in the property context menu after the separator, unchanged and in their existing order.

### Behavioral and presentation constraints

- Resolve the clicked property using its RDFa property identity; do not infer the predicate from display text.
- **Add** must modify the existing live query in place by adding the selected property facet. It must not navigate away, clear existing constraints, or create a new query.
- **Add to new** must retain the current new-live-query behavior.
- Use the funnel icon on both menu actions.
- When a property is already an active facet, show a funnel icon immediately to the right of that property's label.
- Use the shadcn Base Context Menu primitives and the shared Record context-menu architecture; do not create a one-off bespoke menu implementation.

### Shared Record context-menu architecture

- The default Record formatter supplies the base context menu.
- XSLT-based Record formatters inherit the default menu and may add actions, modify inherited actions, or selectively override/remove them.
- Keep action identifiers stable so formatter-specific extensions can target inherited actions.
- For HTTP/HTTPS URI values, retain the planned **Copy link address** and **Go to [URL]** actions.
- Keep subject, property, and value context distinct; property actions must use RDFa semantics.

### Acceptance criteria

- Right-click a property in Record: the first group contains exactly **Add** and **Add to new**, both with funnel icons.
- A separator follows that group; every pre-existing property-menu item remains after it, in the same order and with its existing behavior.
- **Add** adds the selected property facet to the current live query without losing existing constraints or replacing the live query.
- **Add to new** creates a new live query with the selected property facet, matching the previous behavior.
- Verify both actions against RDFa properties whose visible labels are not identical to their predicate IRIs.
- Verify the active-facet funnel appears immediately to the right of the property label and updates when the facet is added or removed.
- Verify the default Record menu and XSLT formatter inheritance/addition/override behavior.
- Verify HTTP/HTTPS value actions: **Copy link address** and **Go to [URL]**.
