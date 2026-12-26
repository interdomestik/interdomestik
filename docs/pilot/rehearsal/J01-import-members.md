# J01 Import of existing members

**Role:** Recorder: staff. Decider: a different tenant administrator.

**Ready when:** WP-09, WP-18: the import screens.

**Synthetic data:** Three files in the real column order (`first_name, last_name, email, member_type, company_code, company_name, contract_number, paid_until, language`): a clean one with 6 rows, one with a broken row and a duplicate, one that repeats the clean file. Addresses only from the approved numbered pilot aliases.

| #   | Step                                                                        | Expected result                                        | Result |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------ | ------ |
| 1   | Recorder opens the import, chooses the broken file and looks at the preview | Each wrong row shows its reason. Nothing is saved      |        |
| 2   | Recorder chooses the clean file and submits it                              | The list has a reference and waits for a decision      |        |
| 3   | Recorder tries to approve the own list                                      | Refused                                                |        |
| 4   | Decider compares the list with the payment evidence and approves            | Six members exist once, with the end dates of the file |        |
| 5   | Recorder submits the repeated file                                          | Refused. The number of members stays the same          |        |

**Evidence to keep:** Row counts before and after each step, list reference, both actors, time of the decision, one screenshot of each refusal.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
