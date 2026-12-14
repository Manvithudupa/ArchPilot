# Product quality report

This report records the Phase 1 audit of ArchPilot and the changes made after
it. It separates measured fixture results from claims that still need real
users.

## What was inspected

- The complete repository: source, tests, scripts, fixtures, README, RELEASE,
  CI, and package checks.
- The included demo repository.
- ArchPilot itself.
- A small TypeScript project.
- A small Python project.
- Generated architecture, conventions, context, plan, readiness, and diff
  output.

## What was already useful

- The local-first workflow was clear: `init`, `analyze`, `context`.
- The index and reports were deterministic and rebuildable.
- Sensitive files were skipped and generated output was redacted.
- Existing `AGENTS.md` files were protected.
- The release checks were strong: typecheck, lint, format, naming, tests,
  build, package inspection, and clean-package installation.
- The demo fixture was realistic enough to show routes, services, models,
  helpers, and tests.

## What was weak

- `context` returned a mostly flat ranked list. It did not separate Read first,
  Review, and Probably unrelated.
- Task input was a raw string. There was no visible action, domain, artifact,
  constraint, or ambiguity interpretation.
- Generic words could contribute to a score. The engine did not require
  task-specific path or filename evidence for a strong match.
- There was no evidence-backed domain clustering.
- There was no readiness report, context diff, local feedback, or evaluation
  harness.
- There was no performance data for larger repositories.
- The README described old defaults and old output headings.
- The product had no honest, reproducible way to show whether a change improved
  file selection.

## Baseline

The baseline was captured from tag `v0.1.0` before the ranking engine changed.
It is stored in `evals/baseline.json`.

| Metric                          | Baseline |
| ------------------------------- | -------- |
| Precision at 3                  | 0.833    |
| Precision at 5                  | 0.844    |
| Recall of expected files        | 0.875    |
| Unrelated-file rate             | 0.000    |
| High-confidence false positives | 0.000    |
| Task interpretation accuracy    | 0.000    |
| Test-association accuracy       | 1.000    |
| Risk-area accuracy              | 0.875    |
| Context budget respected        | 1.000    |
| Unrelated-task safety           | 1.000    |

The baseline missed the migration task and selected extra files for some tasks.
It had no interpretation or domain output, so those metrics were zero by
construction.

## Changes

- Added deterministic task interpretation: action, domain, concepts, technical
  terms, likely artifacts, constraints, and ambiguity.
- Added evidence-backed domain clusters and a likely-domain selection.
- Reworked ranking around task-specific evidence. A read-first file needs path
  or filename evidence, unless it is a strong indirect relationship.
- Added negative treatment for generic words and migration review rules.
- Added Read first, Review if relevant, and Probably unrelated sections.
- Added context budget controls: `--max-files`, `--include-low-confidence`,
  `--show-excluded`, and `--explain`.
- Added a copy-paste agent prompt with tests, verification commands, protected
  files, constraints, and stop conditions.
- Added `archpilot readiness`.
- Added `archpilot context-diff` with local JSON snapshots.
- Added local feedback commands and a privacy-preserving export.
- Added the eight-task evaluation harness and golden context tests.
- Added small, medium, and large performance benchmarks.
- Added CI evaluation coverage and updated the release checks.
- Rewrote the README around the pre-task promise, measured results, and limits.

## Current fixture results

| Metric                          | Baseline | Current |
| ------------------------------- | -------- | ------- |
| Precision at 3                  | 0.833    | 1.000   |
| Precision at 5                  | 0.844    | 1.000   |
| Recall of expected files        | 0.875    | 1.000   |
| Unrelated-file rate             | 0.000    | 0.000   |
| High-confidence false positives | 0.000    | 0.000   |
| Task interpretation accuracy    | 0.000    | 1.000   |
| Test-association accuracy       | 1.000    | 1.000   |
| Risk-area accuracy              | 0.875    | 1.000   |
| Context budget respected        | 1.000    | 1.000   |
| Unrelated-task safety           | 1.000    | 1.000   |

These are deterministic results for one synthetic fixture. They are not user
results and they do not measure productivity.

## Performance

Measured on one Windows x64 machine with Node.js 24.16.0:

| Size   | Files | Init | First analyze | Incremental | Context | Readiness | Peak RSS |
| ------ | ----- | ---- | ------------- | ----------- | ------- | --------- | -------- |
| Small  | 81    | 99ms | 579ms         | 311ms       | 141ms   | 114ms     | 282 MB   |
| Medium | 801   | 90ms | 1601ms        | 447ms       | 202ms   | 178ms     | 282 MB   |
| Large  | 4801  | 91ms | 7285ms        | 677ms       | 341ms   | 308ms     | 282 MB   |

The first large-repository benchmark took about 32 seconds for context and
readiness. The cause was a quadratic test lookup and a full file scan for every
import. Both were replaced with indexed lookups. The table above is the result
after that fix. It is still one local workload, not a speed guarantee.

## Quality gates

- Generic task words do not create high-confidence matches.
- An unrelated task returns no read-first files and no high-confidence matches.
- Every strong match has task-specific evidence.
- The top three files are stable across repeated runs.
- Context output stays inside its file budget.
- The generated prompt includes tests and verification commands where
  available.
- Inferred architecture claims include evidence.
- Low-confidence suggestions are visually and semantically separated.
- Feedback export contains no source contents or raw task text by default.
- Benchmark and evaluation results are reproducible from the checked-in
  fixtures.

## What still needs real users

The repository does not prove:

- reduced agent exploration time;
- fewer wrong-file edits;
- less duplicated code;
- better test coverage;
- developer time savings;
- repeated use;
- disappointment if ArchPilot disappeared.

The evaluation harness and local feedback commands are the measurement tools
for those questions. They are not the answers. Real repositories and real
developers are still required before ArchPilot should be described as a proven
must-have.
