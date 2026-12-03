import path from 'node:path';

export function codeLoginProofDirectory(): string | undefined {
  const directory = process.env.INTERDOMESTIK_CODE_LOGIN_PROOF_DIRECTORY;
  if (directory && !path.isAbsolute(directory)) {
    throw new Error('The code-login proof directory must be absolute.');
  }
  return directory;
}

export function codeLoginAuthStateFile(directory: string, role: string, scope: string): string {
  const proofDirectory = codeLoginProofDirectory();
  const auth = proofDirectory ? path.join(proofDirectory, 'auth') : directory;
  const filename = role === 'admin_mk' ? 'admin' : role;
  return path.join(auth, scope, `${filename}.json`);
}
