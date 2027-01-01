export type HealthResult = {
  status: 'healthy' | 'unhealthy' | 'degraded';
  timestamp: string;
  data?: unknown;
  error?: 'HEALTH_PROBE_FAILED';
  statusCode: number;
};

export interface HealthServices {
  performHealthCheckFn: () => Promise<{
    status: 'healthy' | 'unhealthy' | 'degraded';
    timestamp?: string;
  }>;
}

/**
 * Pure core logic for the Health API.
 * Orchestrates health check and maps results to status codes.
 */
export async function getHealthApiCore(services: HealthServices): Promise<HealthResult> {
  try {
    const health = await services.performHealthCheckFn();
    const statusCode = health.status === 'healthy' ? 200 : 503;

    return {
      status: health.status,
      timestamp: health.timestamp || new Date().toISOString(),
      data: health,
      statusCode,
    };
  } catch {
    return {
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      error: 'HEALTH_PROBE_FAILED',
      statusCode: 503,
    };
  }
}
