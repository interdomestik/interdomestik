# J18 One release and one revert

**Role:** Release operator, the owner approves.

**Ready when:** WP-19: the release bound to the door. [Runbook](../../guides/staging-repeat-cd-runbook.md).

**Synthetic data:** The case of J03 as a marker.

| #   | Step                                                                | Expected result                                                                                  | Result |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------ |
| 1   | The operator writes down the running version                        | It is a known, approved commit                                                                   |        |
| 2   | The operator applies the database step and releases the new version | The site names the new commit. The marker case is readable                                       |        |
| 3   | The operator goes back to the earlier version                       | The site names the earlier commit, works with the new database, and the marker case is unchanged |        |
| 4   | The operator releases the new version again                         | The final version is the approved one                                                            |        |

**Evidence to keep:** Both commits, time of each change, health answer, the marker case after each step.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
