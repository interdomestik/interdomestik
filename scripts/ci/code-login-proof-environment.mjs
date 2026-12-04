import path from 'node:path';
import { localEnvFiles } from './verify-machine-env-files.mjs';

const setting = 'IDENTITY_CODE_LOGIN';

export function assertCodeLoginProofEnvironment({ mode, env = process.env, checkout, standalone }) {
  const hasSetting = Object.hasOwn(env, setting);
  if (mode === 'closed') {
    if (!hasSetting || env[setting] !== 'closed') {
      throw new Error('The serving process must have an explicit closed code-login setting.');
    }
    return;
  }
  if (mode !== 'absent') throw new Error('Unsupported closed code-login proof mode.');
  if (hasSetting) throw new Error('The serving process must omit the code-login setting.');

  const roots = [checkout, standalone];
  if (roots.some(root => typeof root !== 'string' || !path.isAbsolute(root))) {
    throw new Error('The absent-setting proof requires the checkout and standalone proof roots.');
  }
  for (const root of roots) {
    const { files, unsearched } = localEnvFiles(root);
    if (unsearched.length) {
      throw new Error('The absent-setting proof could not inspect the proof roots.');
    }
    if (files.length) throw new Error('The absent-setting proof found loadable environment files.');
  }
}
