import 'server-only';
import { createHmac } from 'node:crypto';

export function viewerDigest(label: string, ...fields: (string | null | undefined)[]): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  const missingInputs = () =>
    new Error(`Missing ${label.split(':')[0].replaceAll('-', ' ')} inputs`);
  if (!secret) throw missingInputs();

  const digest = createHmac('sha256', secret).update(`${label}\0`);
  for (const value of fields) {
    if (!value) throw missingInputs();
    digest.update(`${Buffer.byteLength(value)}:${value}`);
  }
  return digest.digest('hex').slice(0, 24);
}
