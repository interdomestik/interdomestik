import { redirect } from 'next/navigation';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import RetiredAgentWorkspaceClaimsPage from './page';

// Agents have no claim views: the retired URL only redirects and never reads claim data.
describe('retired agent workspace claims', () => {
  it.each(['en', 'sq', 'mk', 'sr', 'de'])(
    'redirects to the agent workspace in %s without forwarding a claim query',
    async locale => {
      vi.mocked(redirect).mockImplementationOnce(url => {
        throw new Error(`redirect:${url}`);
      });
      await expect(
        RetiredAgentWorkspaceClaimsPage({ params: Promise.resolve({ locale }) })
      ).rejects.toThrow(new RegExp(`^redirect:/${locale}/agent/workspace$`));
    }
  );

  it('has no session, database or claim reader dependency', () => {
    const source = readFileSync(path.resolve(__dirname, 'page.tsx'), 'utf8');
    const imports = source.match(/^import .*$/gm) ?? [];
    expect(imports).toEqual(["import { redirect } from 'next/navigation';"]);
  });
});
