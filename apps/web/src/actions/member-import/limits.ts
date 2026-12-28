// Constants for the member import preview. Kept out of the 'use server' module, which may export only async functions.

/** The v1 template's own limit; a larger sheet is answered as a 'limit' file issue. */
export const MEMBER_IMPORT_TEMPLATE_MAX_BYTES = 2 * 1024 * 1024;
/** Hard bound enforced by the action schema before anything is read. */
export const MEMBER_IMPORT_PREVIEW_MAX_BYTES = 4 * 1024 * 1024;
/**
 * Largest file the screen sends. Next's serverActions.bodySizeLimit is 2mb (next.config.mjs) and
 * counts the whole multipart body, so a file just under 2 MiB would be refused in transport.
 */
export const MEMBER_IMPORT_CLIENT_MAX_BYTES = MEMBER_IMPORT_TEMPLATE_MAX_BYTES - 16 * 1024;

export const MEMBER_IMPORT_FILE_KIND = Object.freeze({ extension: '.csv', mime: 'text/csv' });
