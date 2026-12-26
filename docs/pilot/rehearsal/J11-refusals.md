# J11 Nobody sees what is not theirs

**Role:** One account of each role, in both entities.

**Ready when:** J03 to J06 passed.

**Synthetic data:** Two cases that look alike, one in each entity. The addresses of a case and of a file.

| #   | Step                                                                    | Expected result                                 | Result |
| --- | ----------------------------------------------------------------------- | ----------------------------------------------- | ------ |
| 1   | Each role opens the address of the foreign case and of the foreign file | Refused for every role without a right to it    |        |
| 2   | Member signs out, goes back in the browser and reloads                  | No protected page appears                       |        |
| 3   | On one shared computer staff signs in after the member                  | No text of the member is left                   |        |
| 4   | A company contact asks for a case of an employee                        | Refused: no case, file, message or use is shown |        |

**Evidence to keep:** A table role by address with the result, one refusal record per attempt.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
