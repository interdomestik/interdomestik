import { vi } from 'vitest';

export const readOfficeContactPage = vi.fn<
  (authority: unknown, claimId: string) => Promise<unknown>
>(() => Promise.resolve(undefined));

export function OfficeContactPanel({ caseId }: Readonly<{ caseId: string }>) {
  return <aside data-testid="office-agent-contact-panel" data-case={caseId} />;
}
