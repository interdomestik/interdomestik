import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap rounded-lg text-sm font-medium ring-offset-background transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 interactive-press [@media(any-pointer:coarse)]:min-h-11',
  {
    variants: {
      variant: {
        default:
          'bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] hover:bg-[hsl(var(--primary-hover))] active:bg-[hsl(var(--primary-hover))]',
        destructive:
          'bg-[hsl(var(--destructive))] text-[hsl(var(--destructive-foreground))] hover:bg-[hsl(var(--destructive-hover))] active:bg-[hsl(var(--destructive-hover))]',
        outline:
          'border border-[hsl(var(--border-strong))] bg-[hsl(var(--surface))] text-[hsl(var(--primary))] hover:bg-[hsl(var(--primary-soft))]',
        secondary:
          'bg-[hsl(var(--secondary))] text-[hsl(var(--secondary-foreground))] hover:bg-[hsl(var(--secondary-hover))] active:bg-[hsl(var(--secondary-hover))]',
        ghost: 'text-foreground hover:bg-[hsl(var(--primary-soft))]',
        link: 'text-[hsl(var(--primary))] underline-offset-4 hover:underline',
        success:
          'bg-[hsl(var(--success))] text-[hsl(var(--success-foreground))] hover:bg-[hsl(var(--success-hover))] active:bg-[hsl(var(--success-hover))]',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-9 rounded-md px-3',
        lg: 'h-11 rounded-lg px-8 text-base',
        xl: 'h-14 rounded-lg px-10 text-lg',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  /** Localized text while `loading`. The button then keeps one width in both states. */
  loadingLabel?: string;
}

function Spinner({ className }: { readonly className?: string }) {
  return (
    <svg
      className={cn('h-4 w-4 animate-spin', className)}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  );
}

const FACE = 'inline-flex items-center justify-center gap-2.5 [grid-area:1/1]';

/** Both texts share one grid cell, so the wider one sets the width before and during the wait. */
function SteadyLabel({
  loading,
  loadingLabel,
  children,
}: Readonly<{ loading: boolean; loadingLabel: string; children: React.ReactNode }>) {
  return (
    <span className="inline-grid">
      <span aria-hidden={loading || undefined} className={cn(FACE, loading && 'invisible')}>
        {children}
      </span>
      <span aria-hidden={!loading || undefined} className={cn(FACE, !loading && 'invisible')}>
        <Spinner className="shrink-0" />
        {loadingLabel}
      </span>
    </span>
  );
}

const stop = (event: React.SyntheticEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

/**
 * `disabled` does not stop a link. While it waits, none of the given handlers run, in either phase,
 * and a click leads nowhere. The element and its focus stay.
 */
function waitingProps(props: object): Record<string, unknown> {
  const handlers = Object.keys(props).filter(name => /^on[A-Z]/u.test(name));
  return {
    ...Object.fromEntries(handlers.map(name => [name, undefined])),
    'aria-disabled': true,
    onClick: stop,
    onAuxClick: stop,
  };
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading,
      loadingLabel,
      children,
      disabled,
      ...props
    },
    ref
  ) => {
    const Comp = asChild ? Slot : 'button';
    const face = (label: React.ReactNode) =>
      loadingLabel ? (
        <SteadyLabel loading={Boolean(loading)} loadingLabel={loadingLabel}>
          {label}
        </SteadyLabel>
      ) : (
        <>
          <Spinner className="mr-2" />
          Loading...
        </>
      );
    let content = children;
    const hasWaitingFace = Boolean(loadingLabel || loading);
    if (
      hasWaitingFace &&
      asChild &&
      React.isValidElement<React.HTMLAttributes<HTMLElement>>(children)
    ) {
      // The child stays the element (a link stays a link); only its text changes.
      const childProps = loading ? waitingProps(children.props) : undefined;
      content = React.cloneElement(children, childProps, face(children.props.children));
    } else if (hasWaitingFace) {
      content = face(children);
    }
    return (
      <Comp
        data-slot="button"
        data-variant={variant ?? 'default'}
        data-size={size ?? 'default'}
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
        {...(asChild && loading ? waitingProps(props) : {})}
      >
        {content}
      </Comp>
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
