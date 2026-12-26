# J17 Restore after a loss

**Role:** Recovery operator and the owner.

**Ready when:** The backup settings of the target. The tool: `scripts/release-readiness/restore-drill`.

**Synthetic data:** Payments and files of this rehearsal, each with its receipt.

| #   | Step                                                                             | Expected result                                                              | Result |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------ |
| 1   | The operator writes down the time and declares the loss                          | The clock starts                                                             |        |
| 2   | The operator restores database, files, settings and keys into a separate project | The original is not touched. No mail leaves the copy                         |        |
| 3   | The operator compares the receipts with the restored payments                    | Each payment is there once. Missing ones are entered from the receipts, once |        |
| 4   | One restricted account signs in, reads, and makes one safe entry                 | It works, and it sees only its own data                                      |        |

**Evidence to keep:** Loss of the database at most 15 minutes and of files at most 24 hours. Usable within 4 hours in office time, otherwise by 10:00 of the next working day. Times, counts, the drill record.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
