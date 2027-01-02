# Health API

`GET /api/health` returns `DATABASE_PROBE_FAILED` at `services.database.error` and
`REDIS_PROBE_FAILED` at `services.redis.error` when those probes fail. An unexpected
probe failure returns `HEALTH_PROBE_FAILED` at `error`.

GET uses 200 when healthy and 503 when unhealthy or degraded, with `no-store` in
both cases. Service results carry `build.commitSha` and `build.deployEnv`. The
unexpected failure body contains `status`, `timestamp` and `error`.
