'use client';

import { usePathname, useRouter } from '@/i18n/routing';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@interdomestik/ui/components/select';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { formatAdminTenantLabel } from './admin-tenant-label';
import styles from './admin-tenant-selector.module.css';

export type AdminTenantOption = {
  id: string;
  name: string;
  countryCode: string;
};

export function AdminTenantSelector({
  tenants,
  defaultTenantId,
}: {
  tenants: AdminTenantOption[];
  defaultTenantId?: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations('admin.tenant_selector');

  if (tenants.length === 0) return null;

  const selectedTenantId = searchParams.get('tenantId') ?? defaultTenantId ?? undefined;

  const handleTenantChange = (tenantId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('tenantId', tenantId);

    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };

  const selected = tenants.find(tenant => tenant.id === selectedTenantId);
  const label = selected && formatAdminTenantLabel(selected.name, selected.countryCode);

  return (
    <Select value={selectedTenantId ?? ''} onValueChange={handleTenantChange}>
      <SelectTrigger
        aria-label={label ? `${t('placeholder')}: ${label}` : t('placeholder')}
        className={`${styles.choice} h-11 w-[clamp(88px,30vw,220px)] min-w-0 whitespace-nowrap px-2.5 min-[900px]:w-[116px] min-[1100px]:w-[220px] min-[1100px]:px-3 [&>span]:block [&>span]:truncate [&>span]:text-left [&>span]:[direction:rtl]`}
      >
        <SelectValue placeholder={t('placeholder')}>
          {label && <bdi dir="ltr">{label}</bdi>}
        </SelectValue>
      </SelectTrigger>
      <SelectContent data-wp18-theme="admin">
        {tenants.map(tenant => (
          <SelectItem key={tenant.id} value={tenant.id}>
            {formatAdminTenantLabel(tenant.name, tenant.countryCode)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
