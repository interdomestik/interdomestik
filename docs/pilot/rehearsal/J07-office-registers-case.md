# J07 The office registers a case for an existing member

**Role:** Staff at the office.

**Ready when:** Staff intake (SI) with its screens, and the approved identifier class.

**Synthetic data:** One imported member without activation, who comes to the office. One person who is not a member.

| #   | Step                                                 | Expected result                                        | Result |
| --- | ---------------------------------------------------- | ------------------------------------------------------ | ------ |
| 1   | Staff searches the member and opens the registration | The right member and the end date are shown            |        |
| 2   | Staff registers the case with the member's words     | One case with one reference, in the name of the member |        |
| 3   | Staff sends the same registration again              | No second case                                         |        |
| 4   | Staff tries it for the person who is not a member    | Refused, and nothing is stored                         |        |

**Evidence to keep:** Case reference, acting staff member in the history, counts before and after.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
