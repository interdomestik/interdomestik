# J12 The notice one month before the end, and the end

**Role:** Staff, then the member.

**Ready when:** WP-14: the scheduled notice.

**Synthetic data:** Members whose end dates are in one month, today, yesterday, and one month after a short month.

| #   | Step                                                                            | Expected result                                                           | Result |
| --- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------ |
| 1   | The scheduled job runs                                                          | One notice for each member who is due, with the end date and how to renew |        |
| 2   | The job runs a second time, and once at the same time in parallel               | No second notice                                                          |        |
| 3   | One address refuses the mail                                                    | The failure stands in the staff list with its cause, and is tried again   |        |
| 4   | The member with the end date today, and the one with yesterday, open the portal | Today still works. Yesterday gets no new service                          |        |

**Evidence to keep:** Delivery records, last success of the job, the staff list, both portal pages.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
