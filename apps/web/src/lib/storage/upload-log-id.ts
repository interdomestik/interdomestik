// A shape check for IDs whose caller already proved server or database provenance.
export function isOpaqueUploadLogId(id: string | undefined): id is string {
  if (!id) return false;
  return (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
    /^[A-Za-z0-9_-]{21}$/.test(id) ||
    // Legacy API evidence IDs prepend "e" when a nanoid starts with "_" or "-".
    /^e[_-][A-Za-z0-9_-]{20}$/.test(id)
  );
}
