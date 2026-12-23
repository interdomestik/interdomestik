# Shared UI

This package owns reusable UI components, design tokens, and Tailwind styling. Consumers use the subpaths declared in `package.json`.

`@interdomestik/ui/tailwind-preset` provides the shared Tailwind config for app builds. Resolve it through the package export so the config file stays an internal implementation detail. The preset must generate the same CSS for the same content and app configuration.

`src/styles/wp18-theme.css` is a scoped theme for the WP-18 screens. One attribute on the page root turns it on: `data-wp18-theme="staff"` for staff screens, `data-wp18-theme="review"` for the reviewer's, `data-wp18-theme="public"` for the public pages with a larger headline. It changes token values and control sizes inside that element only; every other screen keeps the foundation. Its Onest font files and their licence are in `apps/web/src/app/fonts`; without them the theme keeps the product font.

`useIsMobile(breakpoint)` and `SidebarProvider`'s `mobileBreakpoint` take the first width that is no longer a phone. The default stays 768 px. A caller that changes it owns the matching media queries.

The package owns no tables and makes no tenant or authorization decisions.

For preset changes, generate CSS from `apps/web` with `pnpm exec tailwindcss -c tailwind.config.js -o <output.css>`. Run the design-token contrast tests in `apps/web` when changing tokens or shared styles.
