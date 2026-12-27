import type { ReactNode } from 'react';

export function OfficeNextAction({
  children,
  testId,
}: Readonly<{ children: ReactNode; testId: string }>) {
  return (
    <div
      className="relative grid grid-cols-[minmax(0,1fr)] justify-items-start gap-3 rounded-[var(--radius-panel)] border border-primary/10 bg-primary/10 p-4 ps-6 before:absolute before:inset-y-3 before:start-2 before:w-1 before:rounded-full before:bg-primary"
      data-testid={testId}
    >
      {children}
    </div>
  );
}
