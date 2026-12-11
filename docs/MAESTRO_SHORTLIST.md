# Maestro shortlist

Working branch: `feat/selected-maestro-todos-20261205`

This is the focused shortlist selected from the broader Maestro TODO list.

1. **Created-date Calendar domain query**
   - Fix `temporalDomainQuery()` in `src/canvas/left/personal-date-facet.tsx` to locate the temporal property when the Results view is either nested inside that property or is its sibling.
   - Match the parent-or-sibling lookup already supported by `calendarQuery()`.
   - Add regression coverage for both FCT structures, including the nested-view construction-error case.

2. **CreatedDate Calendar provider discovery**
   - Ensure SHACL discovery supports both valid structures: direct `?shape sh:path ?property` on the input shape, and nested `?shape sh:property ?propertyShape . ?propertyShape sh:path ?property`.
   - Preserve support for both structures; do not replace one with the other.
   - Add regression coverage for each form.

3. **Personal facet provider picker**
   - Reuse the root Breadcrumb Signal button-group interaction.
   - The collapsed trigger shows the selected provider's icon and name, without a chevron.
   - Unfurl provider choices vertically inside a popover.
   - Preserve provider enable/disable behavior; when only one provider is available, show a single toggle button.

4. **Theme selector preview**
   - Make the Theme selector work like the Record format selector.
   - Paint each template preview using that theme's colors.
   - Include enough representative UI/content in the preview to demonstrate the theme's main colors clearly.

