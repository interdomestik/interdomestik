# J04 A failed upload recovers

**Role:** Member, on a phone.

**Ready when:** J03 passed.

**Synthetic data:** One invented file of 3 to 4 MB.

| #   | Step                                                                 | Expected result                                              | Result |
| --- | -------------------------------------------------------------------- | ------------------------------------------------------------ | ------ |
| 1   | Member starts the upload and switches the network off before it ends | The page says that the upload failed and keeps the case open |        |
| 2   | Member switches the network on and tries again                       | The upload completes                                         |        |
| 3   | Member reloads the case                                              | The file is there once, and opens                            |        |
| 4   | A different member opens the address of the file                     | Refused                                                      |        |

**Evidence to keep:** Time of the cut and of the recovery, number of file rows (one), digest, the refusal.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
