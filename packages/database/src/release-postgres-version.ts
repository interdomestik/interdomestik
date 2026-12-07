export const RELEASE_POSTGRES_MAJOR = 17;
export const RELEASE_PROOF_POSTGRES_VERSION = 170012;

export function isReleasePostgresVersion(version: number): boolean {
  return Number.isInteger(version) && Math.floor(version / 10000) === RELEASE_POSTGRES_MAJOR;
}

export function isReleaseProofPostgresVersion(version: number): boolean {
  return version === RELEASE_PROOF_POSTGRES_VERSION;
}
