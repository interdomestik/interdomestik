# J05 Staff answers a case

**Role:** Staff handler of the case, then the member.

**Ready when:** J03 passed. WP-11: notifications.

**Synthetic data:** The case of J03.

| #   | Step                                               | Expected result                                                              | Result |
| --- | -------------------------------------------------- | ---------------------------------------------------------------------------- | ------ |
| 1   | Staff finds the case by its reference and opens it | Member, membership and files are visible. The draft of another member is not |        |
| 2   | Staff sends one public answer                      | The member gets one notification in the own language                         |        |
| 3   | Member opens the case and replies                  | Staff sees the reply once                                                    |        |
| 4   | Staff changes the status and writes a note         | The member sees the new status and its date                                  |        |

**Evidence to keep:** Time of the request and of the first answer, notification record with its language and result, history entries of the case.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
