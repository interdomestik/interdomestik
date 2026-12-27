export const MEMBER_CASE_FILTERS = ['all', 'your-turn', 'office', 'closed'] as const;
export type MemberCaseFilter = (typeof MEMBER_CASE_FILTERS)[number];
export type MemberCaseCounts = Record<MemberCaseFilter, number>;
