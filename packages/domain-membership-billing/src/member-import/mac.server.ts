import { createHmac } from 'node:crypto';

export const canonicalVersion = 'wp18-v1-key1';
type Part = string | number | Uint8Array | null;
type Purpose =
  | 'alias'
  | 'file'
  | 'list'
  | 'submit'
  | 'decide'
  | 'intent'
  | 'intent-binding'
  | 'freshness'
  | 'review-view'
  | 'review-intent'
  | 'review-intent-binding'
  | 'review-freshness'
  | 'viewer';

function partBytes(part: Part) {
  if (part === null) return null;
  return part instanceof Uint8Array ? part : Buffer.from(String(part));
}

// Four-byte unsigned big-endian length per field. 0xffffffff is reserved for null.
// Numeric positions and counts are encoded as decimal ASCII.
export function importMac(tenantId: string, version: string = canonicalVersion) {
  const encoded = process.env.MEMBER_IMPORT_HMAC_KEY_V1;
  if (version !== canonicalVersion || !encoded || !/^[0-9a-f]{64}$/u.test(encoded)) return null;
  const key = Buffer.from(encoded, 'hex');
  return (purpose: Purpose, ...parts: Part[]) => {
    const hmac = createHmac('sha256', key);
    for (const part of [version, purpose, tenantId, ...parts]) {
      const bytes = partBytes(part);
      const length = Buffer.alloc(4);
      length.writeUInt32BE(bytes?.byteLength ?? 0xffffffff);
      hmac.update(length);
      if (bytes) hmac.update(bytes);
    }
    return hmac.digest('hex');
  };
}

export type ImportMac = NonNullable<ReturnType<typeof importMac>>;
