import type { DisposableClient } from '../src/disposable-client';
import type { MigrationExecutionSql } from '../src/migration-execution-contracts';

export async function withReleaseInspection<T>(
  client: DisposableClient,
  inspect: (sql: MigrationExecutionSql) => Promise<T>
): Promise<T> {
  const reserved = await client.reserve();
  try {
    return await inspect(reserved);
  } finally {
    reserved.release();
  }
}
