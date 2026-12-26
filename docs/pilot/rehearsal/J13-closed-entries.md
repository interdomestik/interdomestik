# J13 No way in without an invitation

**Role:** A visitor without an account.

**Ready when:** WP-10; the one door (WP-19).

**Synthetic data:** One address that is unknown to the system.

| #   | Step                                                                | Expected result                                            | Result |
| --- | ------------------------------------------------------------------- | ---------------------------------------------------------- | ------ |
| 1   | Visitor tries to register, by the page and by a direct call         | Refused. No account                                        |        |
| 2   | Visitor asks for a sign-in code for the unknown address             | The same answer as for a known one. No mail and no account |        |
| 3   | Visitor sends the free first check, the company form and a purchase | Closed, by the page and by a direct call                   |        |
| 4   | Visitor opens each old address of the site                          | Nothing is served outside the one door                     |        |

**Evidence to keep:** Number of accounts, requests and sales before and after (unchanged), list of the calls with their answers.

**Stop at once** if a person sees data of someone else, if a message leaves for a real address, or if a step has two results. Then follow the [stop rule](README.md#stop-rule).
