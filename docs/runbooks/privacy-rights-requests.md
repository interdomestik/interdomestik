# Requests about personal data: access, copy, erasure

> **Draft.** In force only after the owner and the data protection officer (DPO) sign it. It was rehearsed on a scratch database with synthetic persons; the rehearsal record is linked from the pull request that changes this file.

Use this page when a person asks what we store about them, asks for a copy, or asks us to erase their data. It serves every request until the software for it exists (WP-13b-1). The other parts are:

- [the statements](privacy-rights-statements.md) that the operator runs,
- [the register](privacy-personal-data-register.md) of every table and bucket with personal data,
- [the retention table](privacy-retention-table.md).

## Who does what

| Role              | Person                               | Does                                                       |
| ----------------- | ------------------------------------ | ---------------------------------------------------------- |
| Receiver          | any staff member                     | passes the request to the case handler on the same day     |
| Case handler      | named by the owner                   | opens the record, checks identity, answers the person      |
| DPO               | named by the owner                   | decides what is given, erased and kept                     |
| Database operator | named by the owner                   | runs the statements and deletes the files                  |
| Second reader     | named by the owner, not the operator | reads the list of what is left before the operator commits |

No agent tool and no development session runs these steps on staging or production (R-24).

## Time

The clock starts when the request arrives anywhere in the company, also at the wrong desk. A request from the member's own account keeps its stored time.

| Step                                | Our target      |
| ----------------------------------- | --------------- |
| Record opened and receipt confirmed | 3 working days  |
| Identity checked                    | 7 days          |
| DPO decision                        | 14 days         |
| Done and answered                   | 30 days at most |

The EU regulation asks for an answer within one month and allows two more months for complex or numerous requests ([GDPR, Article 12(3)](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)). Which period binds us in North Macedonia and in Kosovo: lawyer to confirm.

## A. Every request

1. **Open the record.** Give it a number that says nothing about the person. Write down: time of arrival, channel, what is asked, who handles it, the last day. The record lives in the restricted request register outside the platform and outside the repository.
2. **Collect requests from the platform.** Once a week the operator lists stored deletion requests: audit entries with the action `privacy.data_deletion_requested`. Each one becomes one record. A repeat within 30 days returns the same number and opens no second record.
3. **Confirm the receipt** in the person's language, without repeating personal data.
4. **Check identity.** One of these is enough:
   - the request came from the signed-in account;
   - the person answers from the verified e-mail of the account to a message we send there;
   - the person shows an identity document at the office. Note the kind of document, who looked and when. Make no copy.

   An e-mail address, member number or case number alone is not enough. A representative also shows a written authority for this request. In doubt, stop and ask the DPO before any search.

5. **Find the account.** The operator needs the tenant, the account id and the e-mail. All three must name the same person; otherwise block 1 stops. A person without an account: see the limits at the end.
6. **Decide.** The DPO writes down what is given, erased and kept, and why. Access and erasure are two decisions. If the person asks for both, give the copy first.

## B. Copy of the data

1. Run blocks 1, 2 and 3 of the statements and save the results. End with `rollback;`.
2. Fetch the files of the list from block 2 from the two private buckets.
3. Search the buckets for files without a row, with the statement in step C3.
4. The DPO reads the files, the part `case_correspondence` and every part whose name ends in `_for_review`. Remove what belongs to another person.
5. Look by hand at what the export leaves out. The register names each such table in the column Export.
6. Pack the parts as JSON, add the files, and add one page in the person's language: purposes, recipients, periods, what was left out and why.
7. Hand the copy over at the office or through a link that ends after 7 days. Do not send it by open e-mail.
8. Write down the time of the handover. Delete every working copy.

## C. Erasure

### What is erased, changed and kept

| Data                                                                           | Result                                                             | Why                                                              |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Sessions, password, sign-in codes                                              | deleted                                                            | no longer needed                                                 |
| Notifications, push devices, settings, survey answers, mail logs               | deleted                                                            | no longer needed                                                 |
| Saved drafts, notes, sales activities, card, family members, uploaded policies | deleted                                                            | no longer needed                                                 |
| Name, e-mail, picture, country on the account                                  | replaced by `[erased]`                                             | the row stays, because accounting and audit rows point to its id |
| First contact, sales contact, company list, office registration                | name, e-mail and phone removed                                     | the row proves the sale or the list                              |
| Help requests                                                                  | text and reasons removed                                           | the row proves the service                                       |
| Closed cases that the DPO approved                                             | title, text, messages, notes and file names removed; files deleted | the retention period of the case is over                         |
| Cases that the DPO did not approve                                             | kept                                                               | retention period of the case                                     |
| Membership periods, sales, payments, invoices                                  | kept by internal id                                                | accounting and proof; periods: accountant and lawyer             |
| Payer name on a bank line                                                      | kept                                                               | accounting; the database refuses a change                        |
| Acceptance of the terms and the privacy notice                                 | kept by internal id                                                | proof of the acceptance                                          |
| Audit log                                                                      | kept by internal id                                                | security; corrected only by new rows                             |
| Correspondence with insurers, its shared files, filed inbound documents        | kept                                                               | the database refuses a change; see the limits below              |

The register lists each table with its reason.

### Steps

1. **Check the stops.** An open case, a running membership, an open help request, a dispute or an order of an authority stops the erasure. Block 4 checks the first three, for a subscription and for a membership period of the office or the import. The DPO checks the other two.
2. **Know what cannot be erased yet.** If the office registered the person, block 4 stops. See the limits at the end.
3. **Find files without a row.** An upload that was never confirmed has a file and no row:

   ```text
   select bucket_id, name from storage.objects
   where bucket_id in ('claim-evidence', 'policies')
     and (strpos(name, '/<USER_ID>/') > 0 or strpos(name, '/<CASE_ID>/') > 0)
     and not exists (select from public.claim_documents d where d.file_path = name)
     and not exists (select from public.documents d where d.storage_path = name)
     and not exists (select from public.policies o where o.file_url = name)
     and not exists (select from public.claim_inbound_upload_decisions i where i.file_path = name);
   ```

   Repeat the third line for each approved case. Run it before block 5, and add the result to the list of step 4.

4. **Run the statements** in this order in one session: blocks 1, 4, 5, 6, 7, 8. Block 4 gives the list of the files that go; save it in the record. Do not commit yet. From block 4 on, the account is locked: have the second reader ready before you start.
5. **Read what is left.** Each line of block 8 must be in the table above as kept. The second reader checks it too. If one line is not explained, type `rollback;` and report to the DPO.
6. **Commit.** Type `commit;` and note the time.
7. **Delete the files** of the list from step 4, and no others, in the storage console. The list of block 2 is not for this step: it also holds files of kept cases. Open two of the deleted files afterwards; both must be gone.
8. **Processors.** Ask each processor on the DPO's list to erase the person: mail delivery, error reports, and any other that was active for this person. Note the date of each answer.
9. **Sheets and mail.** Remove the person from office copies of lists and from the shared mailbox.
10. **Erasure list.** Add the tenant, the account id and the approved case ids to the erasure list. It holds no name and no e-mail.
11. **Check.** Run block 1 again with the old e-mail. It must stop with "do not name one person".
12. **Answer the person** in their language: what was erased, what is kept, why and how long, and where they can complain.

### Backups

A backup still holds the person until it expires. We do not change backups. After every restore, and before anybody uses the restored system:

1. take every line of the erasure list that is newer than the backup;
2. read the e-mail that the restored account has, and run blocks 1, 4, 5, 6, 7 and 8 again;
3. delete the files again;
4. write the restore and the repeated erasures into the record.

The answer to the person names the day on which the last backup with their data expires. That number of days: owner to name, from the plan of the database provider.

### If a step fails

An error in the statements changes nothing, because nothing is committed. Type `rollback;`, save the message without personal data and tell the DPO. If the files could not be deleted after the commit, the request stays open, and the operator repeats step 7.

## Record of the act

Keep in the restricted register: number, time of arrival, how identity was checked and by whom, the DPO's decision, the list of files, the lines of block 8, the names of the operator and the second reader, the time of the commit, the answers of the processors, the answer to the person. Do not keep the delivered copy. The platform keeps one audit entry `privacy.erasure_executed` with the request number and no name.

## Limits today

- **Members whom the office registered cannot be erased.** Their account has a sign-in block, and the database refuses to change the e-mail behind it. Block 4 stops before anything changes. The copy works. Until the owner decides how this is done, the DPO tells the person in writing that the request is open and why, and keeps the record open.
- **A person without an account has no statements.** This is someone who only asked for information, downloaded a guide, stands on a company list, or whose office registration was refused. The operator looks for the exact e-mail and the exact phone in `member_leads`, `crm_leads`, `lead_downloads`, `leads`, `sponsor_roster_entries` and `office_registrations` of the entity. The DPO checks each row found. The operator then replaces the values as block 5 does for the same table, one row at a time by its id, in one session, and the second reader checks before the commit. This was not rehearsed.
- The search of block 8 finds whole words. A longer address that ends in the person's address after a sign, such as `x-ana@example.mk`, is shown too; it belongs to somebody else and is no finding.
- When a document name goes, the database marks the valuation or consent that rests on it as revoked.
- The correspondence register, its document lists and the receipts of filed inbound documents refuse every change and deletion. The text in them stays, also after the period of the case has ended. The owner decided that a named contact person is deleted with the case; the database cannot do this yet.
- Nothing is deleted by itself when a period ends. No scheduled job exists.
- A request of a staff member, an agent or a contact person of a company needs its own decision of the DPO. Block 1 stops for staff and agents.
- The deletion of real files and the requests to processors were not part of the rehearsal.
- A question of two countries stays with the entity that holds the account.

## Changes

A new table or column with data of a person turns the check `privacy-personal-data-register` red until the register names it. If the data belongs to members, add it to the export and the erasure blocks as well; the same check compares the two.
