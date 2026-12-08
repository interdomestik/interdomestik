export function parseFailedDeliveriesCursor(
  input: Readonly<{ createdAt?: string | string[]; id?: string | string[] }> = {}
) {
  if (input.createdAt === undefined && input.id === undefined) {
    return { success: true as const, data: undefined };
  }
  if (typeof input.createdAt !== 'string' || typeof input.id !== 'string') {
    return { success: false as const };
  }
  return { success: true as const, data: { createdAt: input.createdAt, id: input.id } };
}
