export function childProof(
  path: string,
  phase: string,
  env: NodeJS.ProcessEnv
): {
  env: NodeJS.ProcessEnv;
  args: string[];
  accept(pid: number | undefined): unknown;
};
