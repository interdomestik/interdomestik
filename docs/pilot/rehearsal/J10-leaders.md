# J10 Branch manager and tenant administrator

**Role:** Branch manager, then tenant administrator.

**Ready when:** J03 passed.

**Synthetic data:** The case of J03 and one case of another branch.

| #   | Step                                                    | Expected result                                                  | Result |
| --- | ------------------------------------------------------- | ---------------------------------------------------------------- | ------ |
| 1   | Branch manager opens the overview                       | Only the own branch. Numbers and dates, no messages and no files |        |
| 2   | Branch manager tries to import and to change a rule     | Refused                                                          |        |
| 3   | Tenant administrator assigns the case to a staff member | The new handler sees it, and the change is in the history        |        |
| 4   | Tenant administrator gives and removes a role           | Only the five pilot roles can be given. The change is recorded   |        |

**Evidence to keep:** Screenshots of both overviews, history of the assignment and of the role.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
