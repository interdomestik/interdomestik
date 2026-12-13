import type { JournalEntry } from './release-migration-journal';

export const wp08OwnerAnchor = {
  idx: 125,
  tag: '0125_wp08_dormant_payment_facts',
  when: 1796958905083,
  hash: '6a72d71d6f2a48d883f4f3bfa3d5290e823eb1a5047c9a5de3450dc3ed3387ad',
} satisfies JournalEntry;

export const wp08OwnerRole = 'interdomestik_wp08_cash_close';

// PG17.12 readback of the exact migration above. Each row contains signature, arguments,
// result, language, security, modes, default expression, and definition hash.
const routineRows = [
  'public.close_membership_office_cash(text,text,date,text) | entity text, office text, office_day date, operation_key text | TABLE(id uuid, state text, collected_mkd_minor bigint, deposited_mkd_minor bigint) | plpgsql | definer | iiiitttt |  | 49bbf030f869439e9027b39e7a906d054f00a24d55736cb196d083f43bfcd3d4',
  'public.record_membership_cash_deposit(text,text,date,date,text,text,bigint,uuid,uuid) | entity text, office text, office_day date, deposited_on date, bank_code text, slip_no text, minor bigint, original_id uuid, replacement_of uuid | uuid | plpgsql | definer |  | NULL::uuid | 5fa5abd43f8cdd97992c20a43ed34ec66c8a3528a82e43d526e06b902cf0b80d',
  'public.verify_membership_cash_deposit(uuid) | target uuid | uuid | plpgsql | definer |  |  | bea41473e9f24812ec57e60618cc553f11764249f5fd2a63c2e47669010b4916',
  'public.wp08_cash_audit(text,text,text,text,uuid) | tenant text, actor text, office text, event text, fact_id uuid | void | sql | invoker |  |  | 50cea477df84550e757c608c83a514fcf2cbfa18816e68248a61cf71faadb9c6',
  'public.wp08_cash_close_policy(text) | tenant text | integer | plpgsql | invoker |  |  | b030604fa9b2ccfbdbdbb52c7725b8fee4a43453d1f7243f4ac4b620650b9004',
  'public.wp08_cash_close_snapshot(text,text,text,date,timestamp with time zone) | tenant text, entity text, office text, office_day date, cutoff timestamp with time zone | TABLE(payment_id uuid, collector_id text, amount bigint, state text) | sql | invoker | iiiiitttt |  | 2d157a40c406f92e266db5872fb20d9c29460e4c7ffc2793ebd158e5b9941a29',
  'public.wp08_cash_deposit_totals(text,text,date) | tenant text, office text, office_day date | TABLE(legal_entity_id text, deposited bigint, pending boolean) | sql | invoker | iiittt |  | 00cc5c187b40fceace22aed7f0ca0a060c6da926712d3b4615e4aaa17266ff42',
  'public.wp08_cash_dispatch() |  | trigger | plpgsql | definer |  |  | 58f70e0bedc0b40bcfce7ddbee7273da483b484ea4bdcca205777a7297e7e90c',
  'public.wp08_cash_finance_actor(text,text,text) | tenant text, entity text, office text | text | plpgsql | invoker |  |  | 1c8e5d06c192b32958868b76af41969ce1ea2cbbbcc44c7de7ce7c2720a4d1c4',
  'public.wp08_cash_lock_office(text,text) | tenant text, office text | void | plpgsql | invoker |  |  | 53c87717857e4fe10307a4302ff71a72882206a8274d23abd384d99bedd78812',
  'public.wp08_cash_require_open_day(text,text,date) | tenant text, office text, day date | void | plpgsql | invoker |  |  | b28866400b8c99b419068fe99a35b2de26f6807c6fad8e0eb5b1591f7becbd13',
  'public.wp08_cash_writer_cutoff() |  | trigger | plpgsql | definer |  |  | 06f6f7ac73138ab9780b2cf504f9925973e8b222b13763ee1b37fdf4162e2334',
] as const;

function parseRoutinePin(row: string) {
  const fields = row.split('|').map(value => value.trim());
  const [signature, args, result, language, security, modes, defaultExpression, bodyHash] = fields;
  if (
    fields.length !== 8 ||
    !signature ||
    args === undefined ||
    !result ||
    (language !== 'sql' && language !== 'plpgsql') ||
    (security !== 'definer' && security !== 'invoker') ||
    !bodyHash ||
    !/^[\da-f]{64}$/u.test(bodyHash)
  ) {
    throw new Error('Invalid WP-08 routine pin');
  }
  return {
    signature,
    arguments: args,
    result,
    language,
    definer: security === 'definer',
    modes: modes || null,
    default_expression: defaultExpression || null,
    body_hash: bodyHash,
  } as const;
}

export const wp08OwnerRoutines: readonly ReturnType<typeof parseRoutinePin>[] =
  routineRows.map(parseRoutinePin);
