---
description: Run the repository checks and fix what fails
argument-hint: [fast]
---

Run the checks and fix whatever fails. Argument: `$ARGUMENTS`

1. Run `pnpm check:fast` if the argument is `fast`, otherwise `pnpm check`. Read the summary at the end: it names the first stage that failed.
2. Fix the cause, not the symptom, then run the same command again. Stop after four rounds and report where it stands.

What to do per stage:

- **typecheck**: fix the types. Do not silence an error with `any` or `@ts-ignore` unless there is no honest alternative; say so if you do.
- **unit tests**: decide whether the code or the test is wrong. A test states intended behaviour; do not weaken or delete one to make it pass without saying why. If you changed behaviour on purpose, update the test and say so.
- **leak check**: wording from the reference Excel was found in a file it must not be in. Rewrite that passage in your own words. Never open, read or quote anything in `eval/reference/`.
- **smoke test**: it lists verdicts that differ from `scripts/smoke-baseline.json` (`Article 9: A -> NA`).
  - If the change was intended (you changed a prompt, the mock or the data on purpose), run `pnpm smoke --update` and say which articles moved and why.
  - If it was not intended, the list is the bug report: find what changed the verdicts. Do not update the baseline to get past it.
  - If it fails before the comparison (Docker not running, a failed model call, a run that did not finish), fix that first.

When done, report in a few lines: which stages ran, what failed and what you changed, and the final summary lines. If the smoke baseline changed, list the moved articles.
