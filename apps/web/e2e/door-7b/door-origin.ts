import { normalizeTenantHost } from '../../src/lib/tenant/tenant-front-door';
import { resolveCountryHostCompatibilityAlias } from '../../src/lib/tenant/tenant-host-aliases';

export function configuredDoorOrigin(env = process.env): string {
  if (env.PW_DOOR_7B !== '1') {
    throw new Error('The door-7b config requires PW_DOOR_7B=1 for a disposable local target');
  }
  if (env.PW_TEST_CONNECT_WS_ENDPOINT || env.SELENIUM_REMOTE_URL) {
    throw new Error('The door-7b project requires its own local Chromium process');
  }

  const origin = env.PW_DOOR_7B_ORIGIN;
  const url = origin && URL.canParse(origin) ? new URL(origin) : null;
  const loopback = /^(?:127\.0\.0\.1|\[::1\]|(?:[a-z0-9-]+\.)*localhost)$/u;
  if (
    !url ||
    origin !== url.origin ||
    !['http:', 'https:'].includes(url.protocol) ||
    !loopback.test(url.hostname) ||
    !url.port
  ) {
    throw new Error('PW_DOOR_7B_ORIGIN must be one explicit HTTP(S) loopback origin with a port');
  }
  const neutralHost = normalizeTenantHost(env.IDA_HOST ?? 'ida.localhost');
  if (url.hostname !== neutralHost || resolveCountryHostCompatibilityAlias(url.host)) {
    throw new Error('PW_DOOR_7B_ORIGIN must match the configured neutral IDA door');
  }
  return url.origin;
}
