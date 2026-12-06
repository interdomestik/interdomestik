export const RELEASE_POSTGRES_MAJOR = 17;
export const RELEASE_PROOF_POSTGRES_VERSION = 170012;

export function isReleasePostgresVersion(version: number): boolean {
  return Number.isInteger(version) && Math.floor(version / 10000) === RELEASE_POSTGRES_MAJOR;
}

export function acceptsReleasePreflightVersion(version: number, pinned: boolean): boolean {
  return pinned ? version === RELEASE_PROOF_POSTGRES_VERSION : isReleasePostgresVersion(version);
}
