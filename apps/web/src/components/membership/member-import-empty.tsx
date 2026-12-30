import { FileText } from 'lucide-react';
import type { ReactNode } from 'react';

/** An empty list under a heading that already names it: mark and one sentence. */
export function MemberImportEmpty({
  testId,
  children,
}: Readonly<{ testId: string; children: ReactNode }>) {
  return (
    <div data-slot="card" className="flex items-center gap-3.5 border bg-card p-5">
      <span data-slot="tile" aria-hidden="true">
        <FileText />
      </span>
      <p data-testid={testId} className="min-w-0">
        {children}
      </p>
    </div>
  );
}
