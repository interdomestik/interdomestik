import 'server-only';
import { viewerDigest } from '@/lib/viewer-digest.server';

export function memberListViewer({
  tenantId,
  id,
}: Readonly<{ tenantId?: string | null; id?: string | null }>): string {
  return viewerDigest('member-list-viewer:v1', tenantId, id);
}
