import { FileText, LockKeyhole, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { PublicBrandMark } from '../../components/home/public-brand-mark';

export type PortalCopy = {
  eyebrow: string;
  panelTitle: string;
  panelBody: string;
  formRegionLabel: string;
  chips: string[];
};

// Headings use the theme's one font family. The shadow carries the page colour below the shell, where
// the open cookie box adds space to the body. The theme name keeps the large public headline out.
const PAGE =
  'min-h-dvh overflow-x-hidden bg-[hsl(var(--background))] shadow-[0_50vh_0_hsl(var(--background))] [&_:is(h1,h2,h3,h4)]:[font-family:inherit]';

const CHIP_ICONS = [LockKeyhole, ShieldCheck, FileText];

export function AuthPortalHero({ copy }: { readonly copy: PortalCopy }) {
  return (
    <section
      data-testid="auth-portal-hero"
      aria-labelledby="auth-portal-title"
      className="hidden rounded-[1.25rem] border border-border bg-[hsl(var(--primary-soft))] p-6 lg:block"
    >
      <p className="text-sm font-semibold text-primary">{copy.eyebrow}</p>
      <h2 id="auth-portal-title" className="mt-1 tracking-[-0.035em]">
        {copy.panelTitle}
      </h2>
      <p className="mt-2 text-muted-foreground">{copy.panelBody}</p>
      <ul className="mt-4 grid grid-cols-3 gap-3">
        {copy.chips.map((chip, index) => {
          const Icon = CHIP_ICONS[index] ?? ShieldCheck;
          return (
            <li
              key={chip}
              className="flex items-center gap-2 rounded-xl bg-card px-3 py-3 text-sm font-medium"
            >
              <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0">{chip}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PortalHeader({ locale }: { readonly locale: string }) {
  return (
    <header className="border-b border-border bg-card pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-16 w-full max-w-[75rem] items-center px-3 sm:min-h-20 sm:px-6">
        {/* A document navigation, like the public header's own step across the auth boundary. */}
        <a
          href={`/${locale}`}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md text-[1.08rem] font-[730] tracking-[-0.045em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline sm:text-[1.35rem]"
        >
          <PublicBrandMark className="size-[1.625rem] shrink-0 text-primary sm:size-8" />
          Interdomestik
        </a>
      </div>
    </header>
  );
}

export function AuthPortalShell({
  locale,
  formRegionLabel,
  children,
}: Readonly<{ locale: string; formRegionLabel: string; children: ReactNode }>) {
  return (
    <div data-testid="auth-ready" data-wp18-theme="sign-in" className={PAGE}>
      <PortalHeader locale={locale} />
      <main className="px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[18px] sm:px-6 sm:pt-10">
        <section
          data-testid="auth-portal-form-region"
          aria-label={formRegionLabel}
          className="mx-auto grid w-full min-w-0 max-w-[40rem] gap-4"
        >
          {children}
        </section>
      </main>
    </div>
  );
}
