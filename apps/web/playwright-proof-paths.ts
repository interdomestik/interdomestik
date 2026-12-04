import path from 'node:path';
import { codeLoginProofPaths } from '../../scripts/ci/code-login-proof-paths.mjs';

export function codeLoginAuthStateFile(directory: string, role: string, scope: string): string {
  const filename = role === 'admin_mk' ? 'admin' : role;
  const proof = codeLoginProofPaths();
  return (
    proof?.file('auth', scope, `${filename}.json`) ??
    path.join(directory, scope, `${filename}.json`)
  );
}
