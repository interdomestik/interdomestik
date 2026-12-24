import * as React from 'react';
import { cn } from '../lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))]',
        secondary:
          'border-transparent bg-[hsl(var(--secondary))] text-[hsl(var(--secondary-foreground))]',
        destructive:
          'border-transparent bg-[hsl(var(--destructive))] text-[hsl(var(--destructive-foreground))]',
        outline: 'border-[hsl(var(--border-strong))] text-foreground',
        success:
          'border-transparent bg-[hsl(var(--success-soft))] text-[hsl(var(--success-soft-foreground))]',
        warning:
          'border-transparent bg-[hsl(var(--warning-soft))] text-[hsl(var(--warning-soft-foreground))]',
        info: 'border-transparent bg-[hsl(var(--info-soft))] text-[hsl(var(--info-soft-foreground))]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

/** A label with such a handler is a target, not only a label. */
const PRESS = /^on(?:Click|(?:Pointer|Mouse|Key)(?:Down|Up))(?:Capture)?$/u;

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div
      data-slot="badge"
      data-variant={variant ?? 'default'}
      data-pressable={Object.keys(props).some(name => PRESS.test(name)) ? '' : undefined}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
