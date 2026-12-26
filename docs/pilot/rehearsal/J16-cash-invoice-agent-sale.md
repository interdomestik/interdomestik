# J16 Cash, company invoice and agent sale (for the later opening of sales)

**Role:** Agent, staff, a second finance person.

**Ready when:** WP-07, WP-08. Run apart from the service journeys, on an isolated setup.

**Synthetic data:** Invented payments only. No live money, no real fiscal document.

| #   | Step                                                                     | Expected result                                          | Result |
| --- | ------------------------------------------------------------------------ | -------------------------------------------------------- | ------ |
| 1   | One membership is sold for cash, one by company invoice, one by an agent | Nothing is active before the verified payment            |        |
| 2   | The second person verifies each payment                                  | The membership becomes active once                       |        |
| 3   | The office closes the day                                                | The cash equals the receipts, or the difference is named |        |
| 4   | One payment is entered twice, and one has no match                       | The second is refused. The other stands on the open list |        |

**Evidence to keep:** Receipt numbers, the daily close, the open list. This page belongs to the gate for new sales, not to the service gate.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
