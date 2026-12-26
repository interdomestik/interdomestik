# J19 Thirteen people at once, and the speed

**Role:** The owner starts it. The tool measures.

**Ready when:** J03 to J06 passed. The tool: `scripts/rehearsal/performance`.

**Synthetic data:** Thirteen accounts, proposed as 9 in Skopje and 4 in Kosovo, each with an own case. Mobile profile and one 4G profile for all.

| #   | Step                                                           | Expected result                                                                                                                                                                       | Result |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | The owner starts ten waves                                     | All thirteen sessions are active at the same time in each wave                                                                                                                        |        |
| 2   | The tool cuts one upload in each member session and repeats it | Each upload recovers once                                                                                                                                                             |        |
| 3   | The tool prints the table                                      | For each journey and entity: first byte at most 0.8 s, largest paint at most 2.5 s, input at most 0.2 s, key action at most 1.5 s, at the 75th percentile, each with its sample count |        |
| 4   | The owner reads the logs of the server                         | No function reached its time limit and no request hangs                                                                                                                               |        |

**Evidence to keep:** The result file of the tool with the class BINDING (every journey, both entities, thirteen accounts, ten full waves), the server logs of the same time.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
