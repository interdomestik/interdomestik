import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

export class UnprovenSelector extends Error {}

export const workflowPath = '.github/workflows/ci.yml';
const auditContractsPath = '.github/workflows/ci-audit-contracts.yml';
const auditWorkflowPaths = [
  workflowPath,
  auditContractsPath,
  '.github/actions/ci-audit-verdict/action.yml',
];

export function loadWorkflow(source) {
  const workflow = yaml.load(source.toString('utf8'));
  const jobs = workflow?.jobs;
  if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs) || !Object.keys(jobs).length) {
    throw new UnprovenSelector('Missing workflow jobs');
  }
  if (Object.values(jobs).some(job => !job || typeof job !== 'object' || Array.isArray(job))) {
    throw new UnprovenSelector('Invalid workflow job');
  }
  return workflow;
}

export function findUnprovenAuditWorkflow(root, baseSha, workflowSource) {
  return auditWorkflowPaths.find(file => {
    try {
      const source = file === workflowPath ? workflowSource : readFileSync(join(root, file));
      const base = execFileSync('/usr/bin/git', ['show', '--no-textconv', `${baseSha}:${file}`], {
        cwd: root,
        env: {
          PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
          GIT_NO_LAZY_FETCH: '1',
          GIT_NO_REPLACE_OBJECTS: '1',
        },
        maxBuffer: 4 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 30_000,
      });
      if (!source.equals(base)) return true;
      if (file === auditContractsPath) loadWorkflow(source);
      return false;
    } catch {
      return true;
    }
  });
}
