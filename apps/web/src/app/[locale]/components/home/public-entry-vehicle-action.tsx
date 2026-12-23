'use client';

import { PUBLIC_FREE_START_ANCHOR_HREF } from '@/lib/public-membership-entry';
import { ArrowRight, CarFront } from 'lucide-react';
import Image from 'next/image';
import { usePublicEntryActivation } from './public-entry-activation';
import vehicleDamagePhoto from './vehicle-damage.webp';

type PublicEntryVehicleActionProps = Readonly<{
  /** Guidance on this page while the public intake is closed. */
  closedHref?: string;
  label: string;
}>;

export function PublicEntryVehicleAction({ closedHref, label }: PublicEntryVehicleActionProps) {
  const activation = usePublicEntryActivation('vehicle');
  return (
    <a
      data-testid="public-entry-vehicle"
      href={closedHref ?? PUBLIC_FREE_START_ANCHOR_HREF}
      data-public-entry-ready={activation.ready}
      onClick={closedHref ? undefined : activation.onClick}
      className="group relative flex flex-col overflow-hidden rounded-[1.375rem] bg-[#0d3559] text-white focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline sm:min-h-[15.5rem] sm:flex-row"
    >
      <span className="relative block h-32 shrink-0 sm:order-last sm:h-auto sm:w-[40%]">
        <Image
          alt=""
          className="object-cover object-[50%_65%]"
          fill
          priority
          sizes="(min-width: 1184px) 474px, (min-width: 640px) 40vw, 100vw"
          src={vehicleDamagePhoto}
        />
        <span className="absolute inset-0 bg-gradient-to-t from-[#0d3559] to-transparent to-35% sm:bg-gradient-to-r" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-4 p-[16px] pt-2 sm:gap-6 sm:p-8">
        <CarFront
          aria-hidden="true"
          className="hidden h-14 w-14 rounded-2xl bg-white/10 p-3 text-[#95ebd6] sm:block"
          strokeWidth={1.6}
        />
        <span className="flex min-h-[3.25rem] w-full items-center justify-between gap-[8px] rounded-xl bg-[#a1f3d6] px-[14px] py-3 font-[650] leading-snug text-[#0a3246] sm:w-fit sm:gap-[12px] sm:px-5 sm:text-lg">
          <span className="min-w-0">{label}</span>
          <ArrowRight
            aria-hidden="true"
            className="h-[20px] w-[20px] shrink-0 transition-transform group-hover:translate-x-1 motion-reduce:transform-none motion-reduce:transition-none"
          />
        </span>
      </span>
    </a>
  );
}
