import 'server-only';

export function codeLoginEnabled(): boolean {
  return process.env.IDENTITY_CODE_LOGIN === 'open';
}
