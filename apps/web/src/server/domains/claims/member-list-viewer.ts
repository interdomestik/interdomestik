import 'server-only';
import { createHmac } from 'node:crypto';

export function memberListViewer({
  tenantId,
  id,
}: Readonly<{ tenantId?: string | null; id?: string | null }>): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!tenantId || !id || !secret) throw new Error('Missing member list viewer inputs');

  return createHmac('sha256', secret)
    .update('member-list-viewer:v1\0')
    .update(`${Buffer.byteLength(tenantId)}:${tenantId}${Buffer.byteLength(id)}:${id}`)
    .digest('hex')
    .slice(0, 24);
}
