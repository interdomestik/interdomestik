interface CompiledRelease {
  stamp: {
    version: 1;
    environment: 'staging' | 'production';
    origin: string;
    commitSha: string;
    buildId: string;
    configSha256: string;
  };
  measured: { origin: string };
}

// Keep this export in its own webpack factory so artifact inspection can call it in isolation.
if (typeof module !== 'undefined') void module.id;

// Preparation substitutes the literal after measuring the effective Next build environment.
export function readReleaseStamp(): CompiledRelease['stamp'] | null {
  const compiled: string | null = (() => null)();
  if (compiled === null) return null;
  const prefix = 'INTERDOMESTIK_RELEASE_STAMP_V1:';
  const release: CompiledRelease = JSON.parse(
    Buffer.from(compiled.slice(prefix.length), 'base64url').toString('utf8')
  );
  if (
    release.stamp.origin !== release.measured.origin ||
    release.stamp.origin !== process.env.NEXT_PUBLIC_APP_URL
  ) {
    throw new Error('Compiled release origin mismatch.');
  }
  return release.stamp;
}
