const OPERATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The id that a draft gets when it is begun; null for anything else. */
export function readSupportHandoffOperationId(value: unknown): string | null {
  return typeof value === 'string' && OPERATION_ID.test(value) ? value : null;
}

/** One draft is one row: the primary key of the message comes from the id of its draft. */
export function supportHandoffIdOf(operationId: string): string {
  return `support_handoff_${operationId}`;
}
