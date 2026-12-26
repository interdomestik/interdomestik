# J03 A member opens a case

**Role:** Member, on a phone with a mobile network.

**Ready when:** J02 passed.

**Synthetic data:** One invented damage to a parked car, two small invented files with known digests.

| #   | Step                                                              | Expected result                                           | Result |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------- | ------ |
| 1   | Member starts a case, leaves it half done, signs out and in again | The draft is there, only for this member                  |        |
| 2   | Member completes and sends the case                               | One case with one reference. The page names who acts next |        |
| 3   | Member adds the two files                                         | Both appear once in the case                              |        |
| 4   | Member downloads one file                                         | Its digest equals the original                            |        |

**Evidence to keep:** Case reference, file digests before and after, time from send to reference, screenshot of the case page.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
