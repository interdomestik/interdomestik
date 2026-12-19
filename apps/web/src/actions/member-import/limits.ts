/** Hard bound on what the preview action reads into memory. A 'use server' module may export only async functions, so the value lives here. */
export const MEMBER_IMPORT_PREVIEW_MAX_BYTES = 4 * 1024 * 1024;
