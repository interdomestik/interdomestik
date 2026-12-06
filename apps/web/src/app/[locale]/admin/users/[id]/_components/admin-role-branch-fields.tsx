'use client';

import { Button } from '@interdomestik/ui/components/button';
import { Input } from '@interdomestik/ui/components/input';
import { Label } from '@interdomestik/ui/components/label';
import { useTranslations } from 'next-intl';
import { useId } from 'react';

export function AdminRoleBranchFields({
  name,
  code,
  onNameChange,
  onCodeChange,
  onCreate,
  createDisabled,
}: Readonly<{
  name: string;
  code: string;
  onNameChange: (name: string) => void;
  onCodeChange: (code: string) => void;
  onCreate: () => Promise<void>;
  createDisabled: boolean;
}>) {
  const t = useTranslations('admin.users_page.roles_panel');
  const id = useId();

  return (
    <div className="grid min-w-0 gap-4 md:grid-cols-3">
      <div className="grid min-w-0 gap-2">
        <Label htmlFor={`${id}-name`}>{t('new_branch_name')}</Label>
        <Input
          id={`${id}-name`}
          value={name}
          onChange={event => onNameChange(event.target.value)}
        />
      </div>
      <div className="grid min-w-0 gap-2">
        <Label htmlFor={`${id}-code`}>{t('new_branch_code')}</Label>
        <Input
          id={`${id}-code`}
          value={code}
          onChange={event => onCodeChange(event.target.value)}
        />
      </div>
      <div className="flex items-end">
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-10 max-w-full whitespace-normal py-2 [overflow-wrap:anywhere]"
          onClick={onCreate}
          disabled={createDisabled}
        >
          {t('create_branch')}
        </Button>
      </div>
    </div>
  );
}
