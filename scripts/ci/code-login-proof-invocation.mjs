const openGateCommands = [
  { command: ['node', 'scripts/run-e2e-lane.mjs', 'pr-ks'], ownsS5: true },
  { command: ['node', 'scripts/run-e2e-lane.mjs', 'pr-mk-contract'], ownsS5: false },
  { command: ['pnpm', 'e2e:gate'], ownsS5: true },
  { command: ['pnpm', 'e2e:gate:pr'], ownsS5: true },
  { command: ['pnpm', '--filter', '@interdomestik/web', 'run', 'e2e:gate'], ownsS5: true },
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
  return { mode: 'open-regression', command, ownsS5: gate.ownsS5 };
}
