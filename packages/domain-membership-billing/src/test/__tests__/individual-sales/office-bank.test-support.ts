import { expect, it } from 'vitest';

import { accepted, success, type SaleFixture } from './individual-sales.test-support';

export function registerOfficeBankCases(fixture: () => Promise<SaleFixture>) {
  it('records and verifies a manual bank credit using different finance actors', async () => {
    const f = await fixture();
    const { issueOfficeBankInvoice } = await import('../../../port/office-bank-invoice');
    const { verifyOfficeBankTransfer } = await import('../../../port/office-bank-payment');
    const { recordOfficeBankItem } = await import('../../../port/office-bank-statement');
    const recorder = await f.addUser('tenant_admin', f.homeBranch);
    const verifier = await f.addUser('admin', null);
    const account = 'SYNTHETIC-MK';
    await f.admin`insert into public.membership_bank_accounts (tenant_id, legal_entity_id, account_ref)
      values (${f.tenantId}, ${f.legalEntityId}, ${account})`;
    const offer = await f.sellable();
    const { sale } = success(
      await f.sale({
        ...accepted(offer, { memberUserId: f.member.id }),
        channel: 'bank_transfer',
      })
    );
    const draft = { saleId: sale.id, receivingAccountRef: account };
    const { invoice } = success(await issueOfficeBankInvoice(f.owner.authority, draft));
    expect(invoice.amountMkdMinor).toBe(sale.amountMkdMinor);
    expect(invoice.documentNumber).toBe(sale.id);
    const bankItem = {
      kind: 'credit',
      legalEntityId: f.legalEntityId,
      accountRef: account,
      bankTransactionId: 'SYNTHETIC-TX',
      bookedOn: sale.soldOn,
      amountMkdMinor: invoice.amountMkdMinor,
      payerName: 'Test payer',
      transferReference: invoice.transferReference,
    };
    const verify = {
      channel: 'bank_transfer',
      paymentId: invoice.id,
      statementAccountRef: account,
      statementItemRef: bankItem.bankTransactionId,
    };
    expect(await verifyOfficeBankTransfer(verifier.authority, verify)).toEqual({
      ok: false,
      code: 'proof_unavailable',
    });
    expect(
      await recordOfficeBankItem(recorder.authority, {
        ...bankItem,
        bookedOn: '9999-12-31',
        payerName: 'Synthetic refusal witness',
      })
    ).toEqual({ ok: false, code: 'invalid' });
    const credit = success(await recordOfficeBankItem(recorder.authority, bankItem));
    expect(await recordOfficeBankItem(recorder.authority, bankItem)).toEqual(credit);
    expect(await verifyOfficeBankTransfer(recorder.authority, verify)).toEqual({
      ok: false,
      code: 'proof_unavailable',
    });
    const [requestedVerification, concurrentVerification] = await Promise.all([
      verifyOfficeBankTransfer(verifier.authority, verify),
      verifyOfficeBankTransfer(verifier.authority, verify),
    ]);
    const verified = success(requestedVerification);
    expect(concurrentVerification).toEqual(verified);
    expect(await verifyOfficeBankTransfer(verifier.authority, verify)).toEqual(verified);

    await f.admin`update public.membership_bank_accounts set active = false
      where tenant_id = ${f.tenantId} and account_ref = ${account}`;
    expect(await recordOfficeBankItem(recorder.authority, bankItem)).toEqual(credit);
    expect(
      await recordOfficeBankItem(recorder.authority, {
        ...bankItem,
        bankTransactionId: 'AFTER-RETIREMENT',
      })
    ).toEqual({ ok: false, code: 'invalid' });
    const reversal = success(
      await recordOfficeBankItem(recorder.authority, {
        kind: 'reversal',
        originalItemId: credit.id,
        bankTransactionId: 'REVERSE-SYNTHETIC-TX',
        bookedOn: sale.soldOn,
      })
    );
    expect(reversal.id).not.toBe(credit.id);
    expect(await verifyOfficeBankTransfer(verifier.authority, verify)).toEqual({
      ok: false,
      code: 'reconciliation_required',
    });

    const actions = await f.admin`select action, actor_id, metadata from public.audit_log
       where tenant_id = ${f.tenantId} and entity_type in ('membership_payment', 'membership_bank_statement_item')
       order by action`;
    expect(actions.map(({ action, actor_id }) => ({ action, actor_id }))).toEqual([
      { action: 'membership.bank_credit_recorded', actor_id: recorder.id },
      { action: 'membership.bank_credit_reversed', actor_id: recorder.id },
      { action: 'membership.bank_invoice_issued', actor_id: f.owner.id },
      { action: 'membership.bank_transfer_verified', actor_id: verifier.id },
    ]);
    expect(JSON.stringify(actions)).not.toContain(bankItem.payerName);
    const [counts] = await f.admin`select
      (select count(*)::int from public.membership_payment_settlements where payment_id = ${invoice.id}) as settlements,
      (select count(*)::int from public.membership_periods where tenant_id = ${f.tenantId}) as periods`;
    expect(counts).toEqual({ settlements: 1, periods: 0 });
  });
}
