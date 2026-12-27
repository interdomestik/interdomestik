import { cn } from '@interdomestik/ui/lib/utils';
import type { ReactNode } from 'react';

export function OfficeNextAction({
  children,
  testId,
  tone = 'primary',
  className,
}: Readonly<{
  children: ReactNode;
  testId: string;
  tone?: 'primary' | 'warning';
  className?: string;
}>) {
  return (
    <div
      className={cn(
        'relative grid grid-cols-[minmax(0,1fr)] justify-items-start gap-3 rounded-[var(--radius-panel)] border p-4',
        tone === 'warning'
          ? 'border-[hsl(var(--warning-border))] bg-[hsl(var(--warning-surface))]'
          : 'border-primary/10 bg-primary/10 ps-6 before:absolute before:inset-y-3 before:start-2 before:w-1 before:rounded-full before:bg-primary',
        className
      )}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
