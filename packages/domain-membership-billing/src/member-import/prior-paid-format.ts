export const PRIOR_PAID_CSV_HEADER =
  'first_name,last_name,email,member_type,company_code,company_name,contract_number,paid_until,language';

export type PriorPaidColumn = SplitColumns<typeof PRIOR_PAID_CSV_HEADER>;

type SplitColumns<Header extends string> = Header extends `${infer First},${infer Rest}`
  ? First | SplitColumns<Rest>
  : Header;

/** A display identifier for a format check, never a stored template version. */
export const PRIOR_PAID_PREVIEW_VERSION = 2;
