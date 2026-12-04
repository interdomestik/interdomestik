const ks = 'gate-ks-sq';
const mk = 'gate-mk-mk';
const mkContract = 'gate-mk-contract';

const openGateCommands = [
  { command: ['node', 'scripts/run-e2e-lane.mjs', 'pr-ks'], projects: [ks] },
  { command: ['node', 'scripts/run-e2e-lane.mjs', 'pr-mk-contract'], projects: [mkContract] },
  { command: ['pnpm', 'e2e:gate'], projects: [ks, mk] },
  { command: ['pnpm', 'e2e:gate:pr'], projects: [ks, mkContract] },
  {
    command: ['pnpm', '--filter', '@interdomestik/web', 'run', 'e2e:gate'],
    projects: [ks, mk],
    needsStateSetup: true,
  },
];

export function parseCodeLoginProofInvocation(args) {
  const [mode, separator, ...command] = args;
  if (mode === '--closed-proof' && args.length === 1) return { mode: 'closed-proof' };
  if (mode !== '--open-regression' || separator !== '--') {
    throw new Error('Unsupported code-login proof invocation.');
  }

  const gate = openGateCommands.find(
    entry =>
      entry.command.length === command.length &&
      entry.command.every((part, index) => part === command[index])
  );
  if (!gate)
    throw new Error('The synthetic open regression requires an approved E2E gate command.');
  return {
    mode: 'open-regression',
    command,
    projects: gate.projects,
    ...(gate.needsStateSetup && { needsStateSetup: true }),
  };
}
