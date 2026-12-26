/** The scope of design standard 1.0 (docs/design/STANDARD.md) for an office surface. */
export const OFFICE_FORM = { 'data-wp18-theme': 'admin', 'data-density': 'work' } as const;
export const STAFF_OFFICE_FORM = { ...OFFICE_FORM, 'data-wp18-theme': 'staff' } as const;

/**
 * The admin pages that already have the form of the standard, by the id of their heading. The shared
 * parts keep the old form for all others; when the last page is here, the list goes.
 */
const OFFICE_FORM_HEADINGS: ReadonlySet<string> = new Set(['admin-claims-heading']);

export function hasOfficeForm(headingId: string | undefined): boolean {
  return headingId !== undefined && OFFICE_FORM_HEADINGS.has(headingId);
}
