import 'server-only';
import { viewerDigest } from './viewer-digest.server';

export function accountTabViewer({
  tenantId,
  id,
  role,
}: Readonly<{ tenantId?: string | null; id: string; role?: string | null }>): string {
  return viewerDigest('account-tab:v1', tenantId, id, role);
}
