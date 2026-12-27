// Rows that several tests of the privacy request need. Synthetic persons only (R-26).
import { staff, tenant, type Row } from './privacy-rights-persons.fixture';

type Named = [string, Row];
const later = new Date(Date.now() + 86_400_000).toISOString();

export const attachment = (id: string, entity: string, key: string, path: string): Named => [
  'documents',
  {
    id,
    tenant_id: tenant,
    entity_type: entity,
    entity_id: key,
    file_name: `${id}.pdf`,
    mime_type: 'application/pdf',
    file_size: 10,
    storage_path: path,
    uploaded_by: staff,
  },
];
export const pack = (id: string, creator: string, more: Row = {}): Named => [
  'share_packs',
  {
    id,
    tenant_id: tenant,
    created_by_user_id: creator,
    document_ids: [],
    expires_at: later,
    ...more,
  },
];
/** An analysis that staff asked for. */
export const run = (id: string, more: Row): Named => [
  'ai_runs',
  {
    id,
    tenant_id: tenant,
    workflow: 'policy_extract',
    model: 'synthetic',
    prompt_version: 'v1',
    input_hash: id,
    requested_by: staff,
    ...more,
  },
];
