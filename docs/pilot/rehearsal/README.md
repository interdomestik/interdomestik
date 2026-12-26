# Rehearsal book

One page for each pilot journey of phase 0 ([DIRECTION](../../engineering/DIRECTION.md), WP-17). The book is a procedure, not a result: a page counts only with its filled record on a named version. Every journey starts as UNTESTED.

## Before the first page

1. The owner has opened the time window and named the operator, the triager and the office staff with their substitutes.
2. The one door has its accepted proof (WP-19), before any data is loaded.
3. The target check passed: [readiness check](../../release/readiness-check.md).
4. Each participant has an own account with the real role, an own browser profile, and signs in normally. No shared password, no copied session.
5. Only invented people, cases, files and payments. Mail goes only to the approved numbered pilot aliases.
6. On staging the owner carries out or starts each step that writes, unless a person has an individual approved account for it. No agent writes (R-24).

## Pages

| Page                                  | Journey                                                               | Who                                                 |
| ------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------- |
| [J01](J01-import-members.md)          | Import of existing members                                            | Recorder: staff                                     |
| [J02](J02-invitation-activation.md)   | Invitation and activation                                             | Member, on an own phone                             |
| [J03](J03-member-opens-case.md)       | A member opens a case                                                 | Member, on a phone with a mobile network            |
| [J04](J04-upload-recovery.md)         | A failed upload recovers                                              | Member, on a phone                                  |
| [J05](J05-staff-answers.md)           | Staff answers a case                                                  | Staff handler of the case, then the member          |
| [J06](J06-internal-note.md)           | Internal notes stay internal                                          | Staff handler, then the member                      |
| [J07](J07-office-registers-case.md)   | The office registers a case for an existing member                    | Staff at the office                                 |
| [J08](J08-green-card-case.md)         | One Green Card case, followed by hand                                 | Staff who holds the mandate, and the business owner |
| [J09](J09-agent-service.md)           | An agent hands service work to the office                             | Agent, then staff                                   |
| [J10](J10-leaders.md)                 | Branch manager and tenant administrator                               | Branch manager, then tenant administrator           |
| [J11](J11-refusals.md)                | Nobody sees what is not theirs                                        | One account of each role, in both entities          |
| [J12](J12-end-of-membership.md)       | The notice one month before the end, and the end                      | Staff, then the member                              |
| [J13](J13-closed-entries.md)          | No way in without an invitation                                       | A visitor without an account                        |
| [J14](J14-stop-triggers.md)           | The three stop triggers and the switch                                | Business owner and staff                            |
| [J15](J15-privacy-requests.md)        | Export and deletion on request                                        | Privacy lead and staff                              |
| [J16](J16-cash-invoice-agent-sale.md) | Cash, company invoice and agent sale (for the later opening of sales) | Agent, staff, a second finance person               |
| [J17](J17-restore.md)                 | Restore after a loss                                                  | Recovery operator and the owner                     |
| [J18](J18-release-revert.md)          | One release and one revert                                            | Release operator, the owner approves                |
| [J19](J19-load-speed.md)              | Thirteen people at once, and the speed                                | The owner starts it                                 |

J01 to J15 and J17 to J19 belong to the service gate. J16 belongs to the later gate for new sales.

## Order

J13 first, on the empty system. Then J01, J02, J03 and J04. Then J05 to J12 and J15. Then J14, J19, J17 and J18. Do a dry run to find faults, fix them, and then the recorded run on one fixed version.

## The record of a page

| Field                                                | Value |
| ---------------------------------------------------- | ----- |
| Version (full commit) and door                       |       |
| Date, start and end (Skopje and UTC)                 |       |
| Participant code and role (no name)                  |       |
| Result of each step: PASS, FAIL, BLOCKED or UNTESTED |       |
| Evidence: file names with their digest               |       |
| Fault: first failed step, expected, seen, time       |       |
| Repeated on (version, result)                        |       |

A blocked step stays blocked: nobody changes a right or the database by hand to finish a page. Records and pictures stay in the private evidence folder, never in this repository. They hold no password, link with a token, session or real name.

## Stop rule

Stop writing, write down the time and the step, and call the triager. Keep the state as it is. Continue only after the owner has said so.

## Close

All pages have a result. The office lead, the technical lead and the owner read the open points. The owner decides on the next step apart from this book.
