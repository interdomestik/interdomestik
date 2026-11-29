# Shared UI

This package owns reusable UI components, design tokens, and Tailwind styling. Consumers use the subpaths declared in `package.json`.

`@interdomestik/ui/tailwind-preset` provides the shared Tailwind config for app builds. Resolve it through the package export so the config file stays an internal implementation detail. The preset must generate the same CSS for the same content and app configuration.

The package owns no tables and makes no tenant or authorization decisions.

For preset changes, generate CSS from `apps/web` with `pnpm exec tailwindcss -c tailwind.config.js -o <output.css>`. Run the design-token contrast tests in `apps/web` when changing tokens or shared styles.
