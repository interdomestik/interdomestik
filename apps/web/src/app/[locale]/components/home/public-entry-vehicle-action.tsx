'use client';

import { PUBLIC_FREE_START_ANCHOR_HREF } from '@/lib/public-membership-entry';
import { ArrowRight } from 'lucide-react';
import Image from 'next/image';
import { usePublicEntryActivation } from './public-entry-activation';
import vehicleDamagePhoto from './vehicle-damage.webp';

type PublicEntryVehicleActionProps = Readonly<{
  /** Guidance on this page while the public intake is closed. */
  closedHref?: string;
  label: string;
  /** Words for a person who has just had an accident. */
  reassurance?: Readonly<{ body: string; title: string }>;
}>;

/** The words stay outside the link, so its name is the situation; the link covers the whole card. */
export function PublicEntryVehicleAction({
  closedHref,
  label,
  reassurance,
}: PublicEntryVehicleActionProps) {
  const activation = usePublicEntryActivation('vehicle');
  return (
    <div className="group relative flex h-full flex-col overflow-hidden rounded-[1.375rem] bg-brand-deep text-white forced-colors:border sm:flex-row">
      <span className="relative block h-[4.5rem] shrink-0 min-[400px]:h-[24vw] sm:order-last sm:h-auto sm:w-[42%]">
        <Image
          alt=""
          className="object-cover object-[50%_20%] sm:object-[35%_50%]"
          fill
          priority
          sizes="(min-width: 1184px) 290px, (min-width: 768px) 25vw, (min-width: 640px) 42vw, 100vw"
          src={vehicleDamagePhoto}
        />
        <span className="absolute inset-0 bg-gradient-to-t from-brand-deep to-transparent to-30% sm:bg-gradient-to-r" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-3 p-[16px] pt-1 sm:gap-6 sm:p-6 lg:p-8">
        {reassurance ? (
          <p data-testid="public-entry-reassurance" className="min-w-0">
            <strong className="block font-[650] sm:text-xl">{reassurance.title}</strong>{' '}
            <span className="mt-0.5 block text-[0.95rem] text-[#d6e4f2] sm:mt-1 sm:text-base">
              {reassurance.body}
            </span>
          </p>
        ) : null}
        <a
          data-testid="public-entry-vehicle"
          href={closedHref ?? PUBLIC_FREE_START_ANCHOR_HREF}
          data-public-entry-ready={activation.ready}
          onClick={closedHref ? undefined : activation.onClick}
          className="flex min-h-[3.25rem] w-full items-center justify-between gap-[8px] rounded-xl bg-brand-mint px-[14px] py-3 font-[650] leading-snug text-foreground after:absolute after:inset-0 after:rounded-[1.375rem] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-brand-deep forced-colors:focus-visible:outline sm:w-fit sm:gap-[12px] sm:px-5"
        >
          <span className="min-w-0">{label}</span>
          <ArrowRight
            aria-hidden="true"
            className="h-[20px] w-[20px] shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transform-none motion-reduce:transition-none"
          />
        </a>
      </div>
    </div>
  );
}
