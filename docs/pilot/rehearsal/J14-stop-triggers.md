# J14 The three stop triggers and the switch

**Role:** Business owner and staff.

**Ready when:** WP-10: triggers.

**Synthetic data:** One seeded case for each trigger: a foreign access, a wrong charge for two clients, an activation without an approved record.

| #   | Step                                                      | Expected result                                               | Result |
| --- | --------------------------------------------------------- | ------------------------------------------------------------- | ------ |
| 1   | Each seeded case is created                               | Each raises its alert, and the alert reaches the named person |        |
| 2   | The owner switches new registrations off                  | New ones are refused at once                                  |        |
| 3   | A member with service opens a case and writes             | Service goes on                                               |        |
| 4   | The owner switches on again after the recorded correction | The change shows who, when and why                            |        |

**Evidence to keep:** Time from event to alert and who got it, the record of the switch.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
