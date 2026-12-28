'use client';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@interdomestik/ui';
import { useState } from 'react';

export const COMPANY_OWNED_VALUE = 'company-owned';

type Props = Readonly<{
  label: string;
  unassignedLabel: string;
  disabled: boolean;
  value: string;
  agents: ReadonlyArray<{ id: string; name: string | null }>;
  onValueChange: (value: string) => void;
}>;

export function UsersAssignmentSelect({
  label,
  unassignedLabel,
  disabled,
  value,
  agents,
  onValueChange,
}: Props): React.JSX.Element {
  const [optionsMounted, setOptionsMounted] = useState(false);
  const selectedLabel =
    value === COMPANY_OWNED_VALUE
      ? unassignedLabel
      : (agents.find(agent => agent.id === value)?.name ?? '');

  return (
    <Select
      disabled={disabled}
      value={value}
      onValueChange={onValueChange}
      onOpenChange={open => {
        if (open) setOptionsMounted(true);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className="h-auto min-h-11 w-full min-w-0 max-w-48 whitespace-normal [overflow-wrap:anywhere] [&>span]:line-clamp-none [&>span]:min-w-0 [&>svg]:shrink-0"
        onFocus={() => setOptionsMounted(true)}
      >
        <SelectValue>{selectedLabel}</SelectValue>
      </SelectTrigger>
      {optionsMounted && (
        <SelectContent>
          <SelectItem value={COMPANY_OWNED_VALUE}>{unassignedLabel}</SelectItem>
          {agents.map(agent => (
            <SelectItem key={agent.id} value={agent.id}>
              {agent.name}
            </SelectItem>
          ))}
        </SelectContent>
      )}
    </Select>
  );
}
