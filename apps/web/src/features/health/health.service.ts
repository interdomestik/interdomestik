import { assertRlsConnectionRoleReady, db } from '@interdomestik/database/db';
import { user } from '@interdomestik/database/schema/auth';

import { readReleaseStamp } from './release-stamp';
import { buildUpstashRedisPingUrl } from './upstash-redis-url';

export interface HealthCheckResult {
  status: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
  build: {
    commitSha: string;
    deployEnv: string;
  };
  services: {
    database: PublicServiceHealth;
    redis?: PublicServiceHealth;
    email?: PublicServiceHealth;
    ai?: PublicServiceHealth;
    push?: PublicServiceHealth;
  };
  metrics: {
    uptime: number;
    memoryUsage: NodeJS.MemoryUsage;
    cpuUsage?: NodeJS.CpuUsage;
  };
}

export interface ServiceHealth {
  status: 'healthy' | 'unhealthy';
  responseTime?: number;
  error?: string;
  lastCheck: string;
}

export interface PublicServiceHealth extends Omit<ServiceHealth, 'error'> {
  error?: 'DATABASE_PROBE_FAILED' | 'REDIS_PROBE_FAILED';
}

/** The health answer needs no session: a probe's own error text (host, role, address) stays inside. */
function publicHealth(
  { error: _internal, ...health }: ServiceHealth,
  code: NonNullable<PublicServiceHealth['error']>
): PublicServiceHealth {
  return health.status === 'healthy' ? health : { ...health, error: code };
}

const startTime = Date.now();

export function resolveBuildMetadata(): HealthCheckResult['build'] {
  const releaseStamp = readReleaseStamp();
  if (releaseStamp) {
    return { commitSha: releaseStamp.commitSha, deployEnv: releaseStamp.environment };
  }
  return {
    commitSha:
      process.env.COMMIT_SHA ||
      process.env.GITHUB_SHA ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.SOURCE_COMMIT ||
      'unknown',
    deployEnv: process.env.INTERDOMESTIK_DEPLOY_ENV || process.env.VERCEL_ENV || 'unknown',
  };
}

async function checkDatabaseHealth(): Promise<ServiceHealth> {
  try {
    const dbStartTime = Date.now();
    await assertRlsConnectionRoleReady();
    // BLOCKED(rc31-u2): no tenant by design -- unauthenticated liveness probe; under the restricted role it succeeds with 0 rows, so liveness is unaffected.
    // db-access-guard: system-exempt -- reason: health-check endpoint performs DB liveness probe only
    await db.select({ id: user.id }).from(user).limit(1);
    const dbResponseTime = Date.now() - dbStartTime;
    return {
      status: 'healthy',
      responseTime: dbResponseTime,
      lastCheck: new Date().toISOString(),
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error instanceof Error ? error.message : 'Unknown database error',
      lastCheck: new Date().toISOString(),
    };
  }
}

async function checkRedisHealth(): Promise<ServiceHealth> {
  try {
    const redisStartTime = Date.now();
    const pingUrl = buildUpstashRedisPingUrl(process.env.UPSTASH_REDIS_REST_URL);
    if (!pingUrl) {
      throw new Error('Upstash Redis REST URL is not configured');
    }
    const response = await fetch(pingUrl, {
      headers: {
        Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`,
      },
    });
    const redisResponseTime = Date.now() - redisStartTime;

    if (!response.ok) {
      throw new Error(`Redis returned ${response.status}`);
    }

    return {
      status: 'healthy',
      responseTime: redisResponseTime,
      lastCheck: new Date().toISOString(),
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error instanceof Error ? error.message : 'Unknown Redis error',
      lastCheck: new Date().toISOString(),
    };
  }
}

export async function performHealthCheck(): Promise<HealthCheckResult> {
  const services: HealthCheckResult['services'] = {
    database: publicHealth(await checkDatabaseHealth(), 'DATABASE_PROBE_FAILED'),
    redis: process.env.UPSTASH_REDIS_REST_URL
      ? publicHealth(await checkRedisHealth(), 'REDIS_PROBE_FAILED')
      : undefined,
    // Service health checks (simplified for now)
    email: { status: 'healthy', lastCheck: new Date().toISOString() },
    push: { status: 'healthy', lastCheck: new Date().toISOString() },
    ai: { status: 'healthy', lastCheck: new Date().toISOString() },
  };

  // Logic allows for "degraded" if needed, but keeping simple "unhealthy" if any service fails for now,
  // or matches original logic: if any fail, overall is unhealthy.
  // Original logic had a slight inconsistency where Redis fail made it degraded if previous was healthy.
  // We'll standardise: if DB is down -> unhealthy. If Redis is down -> degraded?

  let overallStatus: 'healthy' | 'degraded' | 'unhealthy' = 'healthy';

  if (services.database.status === 'unhealthy') {
    overallStatus = 'unhealthy';
  } else if (services.redis?.status === 'unhealthy') {
    overallStatus = 'degraded';
  }

  return {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    build: resolveBuildMetadata(),
    services,
    metrics: {
      uptime: Date.now() - startTime,
      memoryUsage: process.memoryUsage(),
      cpuUsage: process.cpuUsage(),
    },
  };
}
