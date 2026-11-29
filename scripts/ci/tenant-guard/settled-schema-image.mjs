import { ADMISSION_FLOOR, KERNEL_ANCHOR } from './manifest.mjs';
import { SCHEMA_DIR } from './schema-builder-imports.mjs';

// The exact sorted difference of the authenticated anchor and floor kernel walks.
export const SETTLED_IMAGE = `{
  "anchor": ${JSON.stringify(KERNEL_ANCHOR)},
  "floor": ${JSON.stringify(ADMISSION_FLOOR)},
  "admitted": [
    "${SCHEMA_DIR}claim-case-fields.ts",
    "${SCHEMA_DIR}claim-correspondence.ts",
    "${SCHEMA_DIR}claim-inbound-documents.ts",
    "${SCHEMA_DIR}claim-response-requests.ts",
    "${SCHEMA_DIR}exchange-rate-checks.ts",
    "${SCHEMA_DIR}exchange-rate-verifications.ts",
    "${SCHEMA_DIR}legal-acceptance.ts",
    "${SCHEMA_DIR}legal-document-versions.ts",
    "${SCHEMA_DIR}membership-plan-versions.ts",
    "${SCHEMA_DIR}membership-sales.ts",
    "${SCHEMA_DIR}notification-deliveries.ts",
    "${SCHEMA_DIR}notification-preview-restrictions.ts",
    "${SCHEMA_DIR}support-handoff-first-responses.ts",
    "${SCHEMA_DIR}user-locale-preferences.ts"
  ]
}`;

const schemaPath = /^packages\/database\/src\/schema\/[A-Za-z0-9_-]+\.ts$/u;
const keysAre = (value, keys) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));
const matchesIdentity = (value, expected) =>
  keysAre(value, ['commit', 'tree']) &&
  value.commit === expected.commit &&
  value.tree === expected.tree;

export function parseSettledImage(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    !keysAre(value, ['anchor', 'floor', 'admitted']) ||
    !matchesIdentity(value.anchor, KERNEL_ANCHOR) ||
    !matchesIdentity(value.floor, ADMISSION_FLOOR) ||
    !Array.isArray(value.admitted) ||
    !value.admitted.length ||
    !value.admitted.every(
      (file, index, paths) =>
        typeof file === 'string' &&
        schemaPath.test(file) &&
        (index === 0 || paths[index - 1] < file)
    )
  )
    return null;
  return value;
}
