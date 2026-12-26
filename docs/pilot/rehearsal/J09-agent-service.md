# J09 An agent hands service work to the office

**Role:** Agent, then staff.

**Ready when:** J01 passed.

**Synthetic data:** One client of the agent and one member who is not a client of the agent.

| #   | Step                                                                 | Expected result                            | Result |
| --- | -------------------------------------------------------------------- | ------------------------------------------ | ------ |
| 1   | Agent opens the own clients                                          | Only the own clients are listed            |        |
| 2   | Agent hands a request to the office                                  | Staff sees it with the name of the agent   |        |
| 3   | Agent opens a case, a message or a file of the client by its address | Refused, without telling whether it exists |        |
| 4   | Agent looks for a way to sell                                        | No new sale can be started                 |        |

**Evidence to keep:** The handed request, each refusal, unchanged number of sales.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
