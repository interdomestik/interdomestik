# Shared UI

This package owns reusable UI components, design tokens, and Tailwind styling. Consumers use the subpaths declared in `package.json`.

`@interdomestik/ui/tailwind-preset` provides the shared Tailwind config for app builds. Resolve it through the package export so the config file stays an internal implementation detail. The preset must generate the same CSS for the same content and app configuration.

## Design standard 1.0

`docs/design/STANDARD.md` is the rule and `docs/design/prototype/R5.4.html` the picture. The tokens (colours, corners, font) hold for every page and are defined once, in `src/styles/tokens.css`. The form of the parts (control height, headings, tables, tabs) is on inside an element with `data-wp18-theme="<audience>"` (`public`, `sign-in`, `member`, `staff`, `review`, ...). The value names the audience; there is no colour per role, and only `public` differs, by a larger headline. `data-density="work"` on the same element or inside it sets the denser office sizes. A page without the attribute has the colours, corners and font of the standard, with its own sizes until its lane moves it.

`src/styles/wp18.css` imports the scoped files in their order.

- `src/styles/wp18-theme.css`: base type and controls. Tailwind names for the tokens: `rounded-lg` (controls), `rounded-panel`, `rounded-sheet`, `bg-primary-soft`, `bg-primary-mark`, `bg-brand-deep`, `bg-brand-mint`. Type classes: `type-display`, `type-display-long`, `type-lead`, `type-small`, `type-label`.
- `src/styles/wp18-components.css`: the scoped form of `Button`, `Card`, `Badge`, `Tabs`, `Table`, `Alert`, `Dialog`, `Sheet`, `Select`, `Skeleton`. Button variants in the scope: `default` filled, `secondary` quiet, `outline` line, `destructive` danger, size `xl` the main action. `loadingLabel` gives the localized waiting text at a constant width. A `Table` that may be wider than its place takes `scrollLabel`: the scroll area then has a name and a tab stop.
- `src/styles/wp18-parts.css`, `wp18-rows.css`, `wp18-filters.css` and `wp18-public.css`: `Status`, `PageHead`, `StateBlock`, `RowList` and `Row`, `FilterBar`, `MembershipCard`, `PublicBenefits`, `PublicMembership`, `PublicTrust`, `PublicClosing`. They have a look only inside the scope.

Parts take finished, localized text; the package has no catalogue. Links take `linkAs`, the app's localized `Link`. `PageHead` with a `titleId` can take the focus from a script. `StateBlock` takes `headingLevel` 2 (default) or 3 inside a page, and 1 only where the block is the whole page (error, not found, offline), so a page keeps one first heading. `DialogContent`, `SheetContent` and `SelectContent` render in a portal outside the page's scope, so pass `data-wp18-theme` to them; the overlay follows.

The Onest files and their licence are in `apps/web/src/app/fonts`, loaded once by the root layout.

`useIsMobile(breakpoint)` and `SidebarProvider`'s `mobileBreakpoint` take the first width that is no longer a phone. The default stays 768 px. A caller that changes it owns the matching media queries.

The package owns no tables and makes no tenant or authorization decisions.

For preset changes, generate CSS from `apps/web` with `pnpm exec tailwindcss -c tailwind.config.js -o <output.css>`. Run the design-token contrast tests in `apps/web` when changing tokens or shared styles.
