# ArchPilot evaluations

This directory measures file selection and task interpretation against a fixed
fixture. It is not a user study and it does not measure productivity.

## Run

```bash
npm run build
npm run evals
```

The runner copies `examples/demo-repo` to a temporary directory for each task,
runs `init`, `analyze`, and `context`, and writes:

- `evals/results/latest.json` — machine-readable results.
- `evals/results/latest.md` — human-readable table.
- `evals/baseline.json` — the stored baseline, when run with `--baseline`.

The stored baseline in `evals/baseline.json` was captured from tag `v0.1.0`
before the ranking engine changed. To compare another CLI build, create a
worktree for that revision and pass its CLI:

```bash
git worktree add .baseline-worktree v0.1.0
npx tsx evals/run-evals.ts --cli .baseline-worktree/src/cli.ts
```

Remove the worktree when you are done. Do not overwrite the stored baseline
unless the fixture and contracts are unchanged.

## Metrics

- **Precision at 3 and 5**: relevant files in the top 3 or 5 read-first files,
  divided by the number of files in that window. An empty result for an
  unrelated task counts as 1.
- **Recall**: expected read-first files found anywhere in the read-first list.
- **Unrelated-file rate**: forbidden files in the read-first list, divided by
  the read-first count.
- **High-confidence false-positive rate**: high-confidence read-first files that
  are not expected or acceptable, divided by all high-confidence read-first
  files.
- **Interpretation accuracy**: action and domain both match the contract.
- **Test association accuracy**: expected related tests found.
- **Risk-area accuracy**: expected risk areas found.
- **Budget respected**: read-first files stay within the contract budget.
- **Unrelated-task safety**: an unrelated task returns no read-first files and
  no high-confidence matches.

## Rules

- Do not add a task to make the score look better.
- Do not select every file. Precision and unrelated-file rate matter.
- Keep expected files and acceptable files separate.
- Store a new baseline only when the fixture and contracts are unchanged.
- Treat a change as an improvement only when precision stays stable or improves,
  high-confidence false positives do not increase, unrelated-task safety stays
  safe, and the context budget is respected.
