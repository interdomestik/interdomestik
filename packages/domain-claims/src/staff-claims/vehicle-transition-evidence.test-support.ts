import { vi, type Mock } from 'vitest';

type Chain = {
  joins: ReturnType<typeof vi.fn>[];
  limit: ReturnType<typeof vi.fn>;
  lock: ReturnType<typeof vi.fn>;
};
export function rowsFor(select: Mock, ...rows: unknown[][]) {
  const chains: Chain[] = [];
  for (const result of rows) {
    const lock = vi.fn().mockResolvedValue(result);
    const limit = vi.fn().mockReturnValue(Object.assign(Promise.resolve(result), { for: lock }));
    const where = vi.fn().mockReturnValue(Object.assign(Promise.resolve(result), { limit }));
    const innerJoin = vi.fn();
    const leftJoin = vi.fn();
    const from: Record<string, unknown> = { where, innerJoin, leftJoin };
    innerJoin.mockReturnValue(from);
    leftJoin.mockReturnValue(from);
    select.mockReturnValueOnce({ from: vi.fn().mockReturnValue(from) });
    chains.push({ joins: [innerJoin, leftJoin], limit, lock });
  }
  return chains;
}
