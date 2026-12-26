import { ClaimsFilterSelect } from '@/components/admin/claims/claims-filter-select';

export type FilterOption = Readonly<{
  href: string;
  isActive: boolean;
  label: string;
  testId: string;
  value: string;
}>;

type Props = Readonly<{
  disabled: boolean;
  isPending: boolean;
  label: string;
  onChoose: (option: FilterOption) => void;
  options: readonly FilterOption[];
  testId: string;
  /** The value on its way; without one the list shows what the address says. */
  pendingValue: string | undefined;
}>;

/** One of the three lists of the queue: each choice has the address the server built for it. */
export function StaffClaimsFilterGroup({
  disabled,
  isPending,
  label,
  onChoose,
  options,
  testId,
  pendingValue,
}: Props) {
  const current = options.find(option => option.isActive)?.value ?? options[0]?.value ?? '';

  return (
    <ClaimsFilterSelect
      label={label}
      options={options}
      value={pendingValue ?? current}
      onChange={value => {
        const option = options.find(candidate => candidate.value === value);
        if (option) onChoose(option);
      }}
      testId={testId}
      disabled={disabled}
      isPending={isPending}
    />
  );
}
