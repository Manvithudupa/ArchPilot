# ArchPilot

**Your AI coding agent can write code. ArchPilot tells it where to look first and which rules to follow.**

ArchPilot is a local-first CLI that reads a repository and produces a small,
evidence-labeled context package for one development task. It does not edit
source code, call a cloud model, or require an account.

The core workflow is three commands:

```bash
archpilot init
archpilot analyze
archpilot context "Add OAuth login"
```

The result answers:

- Which files should the agent read first?
- Which files are only worth reviewing?
- Which files are probably unrelated?
- Which project rules and tests matter?
- What could go wrong?
- Which commands should verify the change?

## Why use this with Cursor, Claude Code, or another agent?

Those tools are good at reading files once they know which files matter. In a
real repository, the hard part is often before that: finding the existing
service, the route that calls it, the model, the test, and the project rule that
the change must follow.

ArchPilot is a pre-task map. It does not replace an agent and it does not write
the change. It gives the agent a smaller, labeled starting point so it spends
less time exploring unrelated files and less time inventing a second helper for
something the repository already has.

This is a product hypothesis backed by a reproducible fixture evaluation, not a
proven productivity claim. Real-user validation is still required. See
[What still needs real users](#what-still-needs-real-users).

## What it produces

For `archpilot context "TASK"`:

- a visible task interpretation: action, domain, concepts, likely artifacts,
  constraints, and ambiguity;
- an evidence-backed likely domain cluster;
- **Read first** files with score, confidence, direct or indirect relationship,
  reasons, evidence, role, related tests, and import links;
- **Review if relevant** files, always labeled low confidence;
- **Probably unrelated** files as a count, with examples behind
  `--show-excluded`;
- relevant project rules, symbols, tests, risks, constraints, and verification
  commands;
- a context budget and a copy-paste prompt for an AI coding agent.

It also writes a JSON snapshot so `context-diff` can compare the next analysis
with the previous one.

## Quick start

```bash
cd my-project
archpilot init
archpilot analyze
archpilot context "Add OAuth login"
```

The first useful result normally takes seconds. The included demo analysis took
0.5 seconds in a local run; the benchmark table below gives measured times for
larger fixtures.

### 1. Initialize

```bash
archpilot init
```

This creates `.archpilot/` with a configuration file, an index directory, and
generated/report directories. It does not delete user files. It does not replace
an existing configuration unless you pass `--force`.

### 2. Analyze

```bash
archpilot analyze
```

The scanner detects languages, frameworks, package managers, test tools,
routes, services, models, and project rules. It builds a rebuildable local
SQLite index and writes:

```text
.archpilot/reports/architecture.md
.archpilot/reports/conventions.md
.archpilot/generated/AGENTS.md
```

Use `--full` to rescan every eligible file. Use `--write-agents` to create or
update a root `AGENTS.md` only when that is safe.

### 3. Get task context

```bash
archpilot context "Add OAuth login"
```

Example from the included demo:

```text
Task context generated.

Task understood as: add authentication and permissions
Likely domain: Authentication and permissions (high)
Read first: 2 files
Review: 0 files
Confidence: high
Related tests: 1
Risk areas: Authentication and permissions
Budget: 12 files; excluded low confidence: 0

Written to: .archpilot/generated/context-add-oauth-login.md
```

The Markdown starts with the task interpretation and the likely domain, then
separates files into **Read first**, **Review if relevant**, and **Probably
unrelated**. Each strong file includes evidence such as:

```markdown
### `src/services/auth-service.ts`

- Confidence: **high**
- Score: 37.6
- Relationship: direct
- Role: service
- Domain: `authentication`
- Why included: exports a symbol that matches "oauth"
- Why included: defines a symbol that matches "oauth"
- Why included: file text mentions "oauth"
- Evidence: `export:startOAuthLogin`, `symbol:startOAuthLogin`,
  `text:oauth`, `path:src/services/auth-service.ts`
- Related tests: `tests/auth-service.test.ts`
- Imported by: `src/routes/auth.ts`, `tests/auth-service.test.ts`
```

The copy-paste prompt tells the agent which files to read first, which patterns
to reuse, which files not to change without review, which tests to update, which
commands to run, and when to stop and ask for clarification.

### 4. Check readiness

```bash
archpilot readiness "Add OAuth login"
```

Example:

```text
Agent readiness: 81/100
Confidence: high

Strong coverage:
  - src/services/auth-service.ts: exports a symbol that matches "oauth"
  - src/routes/auth.ts: file text mentions "oauth"
  - Authentication and permissions domain: src/lib/permissions.ts, ...
  - Related tests: tests/auth-service.test.ts

Missing information:
  - OAuth provider configuration was not detected in the read-first files.

Recommendation: Inspect `src/services/auth-service.ts` before implementation,
then confirm the related tests and constraints.
```

Readiness is a heuristic. It measures available evidence, not correctness or
production safety. A low score is useful because it lists what is missing.

### 5. Compare context over time

```bash
archpilot context-diff "Add OAuth login"
```

This compares the last saved context snapshot with a fresh analysis. It shows
newly selected files, removed files, confidence changes, domain changes, risk
changes, verification-command changes, and review-only changes. It does not
overwrite the snapshot.

### 6. Record local feedback

```bash
archpilot feedback helpful
archpilot feedback not-helpful
archpilot feedback wrong-files
archpilot feedback missing-files
archpilot feedback export
```

Feedback is stored locally in `.archpilot/feedback.jsonl`. Nothing is sent
anywhere. The export hashes file paths by default and contains no source code,
file contents, secrets, or raw task text. Use `--include-paths` only when you
deliberately want plain paths.

The interactive feedback prompt after `context` appears only in a terminal.
Disable it with `--no-feedback` or `feedback.enabled: false`.

## Demo in under three minutes

The repository includes a realistic fixture at `examples/demo-repo`. Copy it to
a temporary directory so generated files do not pollute the source tree:

```bash
cp -R examples/demo-repo /tmp/archpilot-demo
cd /tmp/archpilot-demo
archpilot init
archpilot analyze
archpilot context "Add OAuth login"
archpilot readiness "Add OAuth login"
```

The fixture has authentication, invitations, payments, users, permissions,
reporting, migrations, and tests. Try these tasks:

```bash
archpilot context "Add team invitations"
archpilot context "Refactor the payment service"
archpilot context "Add input validation"
archpilot context "Add a reporting export"
archpilot context "Fix a user permission bug"
archpilot context "Add a database migration"
archpilot context "Add WebSocket support for live cursors"
```

The last task has no matching domain. ArchPilot should return no read-first
files and no high-confidence matches. That is the intended safe behavior.

### Without ArchPilot

An agent starts from the task text and explores. In a repository with several
services, it can miss the existing service, miss the related test, or duplicate
a helper that already exists. This is the failure mode the product is designed
to reduce. It is not a measured claim about every agent or repository.

### With ArchPilot

The agent receives the existing service, route, model, related test, project
rules, risks, and verification commands first. The demo makes this inspectable
without a cloud account.

## Evaluation results

The evaluation harness is in `evals/`. It runs eight fixed tasks against the
included demo fixture and reports precision, recall, unrelated-file rate,
high-confidence false positives, interpretation accuracy, test association, and
risk-area accuracy.

Run it:

```bash
npm run evals
```

Current fixture results:

| Metric                          | Baseline `v0.1.0` | Current |
| ------------------------------- | ----------------- | ------- |
| Precision at 3                  | 0.833             | 1.000   |
| Precision at 5                  | 0.844             | 1.000   |
| Recall of expected files        | 0.875             | 1.000   |
| Unrelated-file rate             | 0.000             | 0.000   |
| High-confidence false positives | 0.000             | 0.000   |
| Task interpretation accuracy    | 0.000             | 1.000   |
| Test-association accuracy       | 1.000             | 1.000   |
| Risk-area accuracy              | 0.875             | 1.000   |
| Context budget respected        | 1.000             | 1.000   |
| Unrelated-task safety           | 1.000             | 1.000   |

These are deterministic results for one checked-in fixture. They are not user
results, benchmark results from other repositories, or evidence of productivity
gains. The baseline was captured from tag `v0.1.0` before the ranking engine
changed. The current candidate is `v0.2.0`. `evals/baseline.json` stores it.

The evaluation deliberately does not reward selecting every file. An empty
result for an unrelated task counts as correct. A change is treated as an
improvement only when precision stays stable or improves, high-confidence false
positives do not increase, unrelated-task safety stays safe, and the context
budget is respected.

Golden context tests in `tests/integration/golden-context.test.ts` enforce the
same contracts: expected files in Read first, no forbidden high-confidence
files, acceptable domain and action, related tests, risks, confidence ranges,
budget, stable top results, and the required prompt sections.

## Performance

Run:

```bash
npm run bench
```

Measured on one Windows x64 machine with Node.js 24.16.0, using generated
repositories with services, routes, helpers, and tests:

| Size   | Files | Init | First analyze | Incremental | Context | Readiness | Reused | Backend        |
| ------ | ----- | ---- | ------------- | ----------- | ------- | --------- | ------ | -------------- |
| Small  | 81    | 99ms | 579ms         | 311ms       | 141ms   | 114ms     | 81     | better-sqlite3 |
| Medium | 801   | 90ms | 1601ms        | 447ms       | 202ms   | 178ms     | 801    | better-sqlite3 |
| Large  | 4801  | 91ms | 7285ms        | 677ms       | 341ms   | 308ms     | 4801   | better-sqlite3 |

Peak RSS in that run was 282 MB. These are local wall-clock measurements, not a
speed guarantee. Run the benchmark on your platform before making a performance
claim. Results are written to `benchmarks/results/`.

Large repositories are protected by the context budget, ignore rules, file-size
limits, and incremental indexing. The benchmark is a stress test, not a promise
that every 5,000-file repository behaves the same way.

## How ranking works

Ranking is deterministic and local. It uses:

- exact path and file-name matches;
- task tokens, synonyms, and word stems;
- exported and declared symbols;
- file text;
- import and reverse-import relationships;
- test associations;
- route-service-model chains;
- component-service relationships;
- documentation and configuration references;
- recent Git changes;
- package and dependency relationships;
- file role and directory domain.

Quality rules:

- A file does not get a strong score only because it is a source file.
- Generic words such as `service`, `feature`, `add`, `change`, `refactor`, and
  `file` do not create strong matches.
- A read-first file needs task-specific evidence and path or filename evidence,
  unless it is a strong indirect relationship.
- Low-confidence candidates are separated and labeled.
- Zero-relevance files are never used to fill the budget.
- Ties are broken by repository-relative path, so repeated runs are stable.
- Migration files are review-only unless the task action is `migrate`.
- A domain boost applies only when the file has a path match in that domain.

Confidence is a heuristic label, not a probability:

- `high`: direct, task-specific evidence with a strong score.
- `medium`: direct evidence with a weaker score.
- `low`: review-only or weak evidence.

## What happens when ArchPilot is uncertain

It says so instead of padding the result.

- If no file has task-specific evidence, Read first is empty and the command
  says no strong matches were found.
- Weak candidates appear under Review if relevant and stay low confidence.
- Ambiguous tasks show the interpretation and possible ambiguity.
- `--show-excluded` explains why examples were not selected.
- `--include-low-confidence` adds review candidates to the selected list, but
  they remain labeled low confidence.
- `--max-files` enforces the budget.

Example explanation:

```text
This file was not selected because "service" is a generic term with no
matching domain evidence.
```

## Supported languages and tools

Primary parsing support:

- TypeScript and JavaScript (`ts`, `tsx`, `mts`, `cts`, `js`, `jsx`, `mjs`, `cjs`).
- Python (`py`).
- Go (`go`).

Detection support includes npm, pnpm, Yarn, Bun, Next.js, React, Vite, Express,
NestJS, Fastify, Vue, SvelteKit, Koa, Angular, Expo, Prisma, SQLAlchemy,
Pydantic, Zod, Vitest, Jest, Pytest, Go test, FastAPI, Django, Flask, Gin, Echo,
and Fiber.

Other languages do not cause a failure. ArchPilot reports file statistics and
basic directory information, but does not parse symbols from unsupported files.

## Command reference

### `archpilot init`

```text
--force     Replace .archpilot/config.json only
--json      Machine-readable JSON only
--no-color  Disable color
--verbose   Diagnostic output
```

### `archpilot analyze`

```text
--full          Rescan all eligible files
--quiet         Print only errors and the final result
--write-agents  Create or update root AGENTS.md when safe
--json          Machine-readable JSON only
--no-color      Disable color
--verbose       Diagnostic output
```

### `archpilot context <task...>`

```text
--max-files <number>       Maximum files to include (1-200)
--stdout                   Print Markdown instead of writing a file
--include-low-confidence   Include review candidates in the selected list
--show-excluded            List examples of files that were not selected and why
--explain                  Show more ranking evidence and reasons
--no-feedback              Do not print the local feedback prompt
--json                     Machine-readable JSON only
--no-color                 Disable color
--verbose                  Diagnostic output
```

### `archpilot readiness <task...>`

```text
--max-files <number>  Maximum files to consider (1-200)
--stdout              Print the readiness report instead of writing a file
--json                Machine-readable JSON only
--no-color            Disable color
--verbose             Diagnostic output
```

### `archpilot context-diff <task...>`

```text
--max-files <number>  Maximum files to consider (1-200)
--stdout              Print the diff instead of writing a file
--json                Machine-readable JSON only
--no-color            Disable color
--verbose             Diagnostic output
```

### `archpilot feedback <kind>`

Kinds: `helpful`, `not-helpful`, `wrong-files`, `missing-files`, `export`.

```text
--task <task>       Task whose latest context snapshot should receive feedback
--category <name>   Optional task category for anonymized export
--include-paths     Include plain paths in an export instead of hashes
--stdout            Print an export instead of writing a file
--json              Machine-readable JSON only
--no-color          Disable color
--verbose           Diagnostic output
```

### `archpilot plan <task...>`

```text
--max-files <number>       Maximum files to include (1-200)
--stdout                   Print the plan instead of writing a file
--include-low-confidence   Include low-confidence files in the estimates
--json                     Machine-readable JSON only
--no-color                 Disable color
--verbose                  Diagnostic output
```

### `archpilot verify`

Checks required files, test conventions, naming patterns, direct database access
in route handlers, new dependencies, large change sets, duplicate utilities, and
verification commands. Exit code 1 means one or more error findings.

### `archpilot doctor`

Checks Node.js, configuration, directories, index readability, backend
selection, permissions, Git, provider configuration (without printing secrets),
and generated-file access.

### Global options

```text
-h, --help     Print help
-V, --version  Print the ArchPilot version
--json         Machine-readable JSON only
--no-color     Disable color (NO_COLOR is also respected)
--verbose      Verbose diagnostics, including stack traces on errors
```

JSON mode writes one JSON document to stdout. Errors include `ok: false`, a
message, a hint when available, and the exit code.

## Configuration

`archpilot init` writes a configuration like this:

```json
{
  "version": 1,
  "include": ["src/**", "app/**", "lib/**", "packages/**", "tests/**", "test/**", "migrations/**"],
  "ignore": ["node_modules/**", "dist/**", "build/**", "coverage/**", ".next/**", ".archpilot/**"],
  "maxFileSizeKb": 500,
  "provider": {
    "name": "none"
  },
  "output": {
    "writeAgentsFile": false,
    "maxContextFiles": 12
  },
  "ranking": {
    "minRelevanceScore": 3
  },
  "feedback": {
    "enabled": true
  }
}
```

| Field                       | Meaning                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `version`                   | Schema version. Must be `1`.                                                             |
| `include`                   | Glob patterns for included files. Root manifests and entry points are always considered. |
| `ignore`                    | Additional ignore patterns. `.gitignore` and `.archpilotignore` are also respected.      |
| `maxFileSizeKb`             | Files above this size are indexed as metadata only.                                      |
| `provider.name`             | `none`, `openai`, `anthropic`, or `ollama`. No current command uses it.                  |
| `output.writeAgentsFile`    | Allow root `AGENTS.md` creation or update when safe. Defaults to `false`.                |
| `output.maxContextFiles`    | Default file limit for `context`, `readiness`, and `plan`. Defaults to `12`.             |
| `ranking.minRelevanceScore` | Minimum score for a strong match. Must be between 1 and 50. Defaults to `3`.             |
| `feedback.enabled`          | Show the local feedback prompt in an interactive terminal. Defaults to `true`.           |

Invalid values produce an actionable error and exit code 2.

If include patterns match no source files, ArchPilot scans all supported source
files and prints a warning. This keeps unusual layouts useful without hiding the
behavior.

## Privacy and security

ArchPilot is local-first.

- No analytics, account, or API key.
- No command sends repository data to a provider.
- Generated reports, context, snapshots, and feedback stay inside `.archpilot/`
  except when you enable root `AGENTS.md` writes.
- `.env`, `.env.*`, `.npmrc`, `.netrc`, private key files, credential files, and
  similar sensitive files are never read as source.
- Sensitive directories such as `.ssh`, `.aws`, and `.gnupg` are skipped.
- Token-like values, API keys, private key blocks, password assignments, and URL
  credentials are redacted before generated output is written.
- Entire source files are not copied into context. Only a short redacted excerpt
  is stored for local ranking.
- Feedback export contains no source code, file contents, secrets, or raw task
  text. Paths are hashed unless `--include-paths` is set.

Secret detection is heuristic. It is not a guarantee. Review generated files
before you share them.

### Feedback storage

`archpilot feedback` stores one JSON line per event in
`.archpilot/feedback.jsonl`:

- timestamp and ArchPilot version;
- the task text, redacted and truncated to 500 characters;
- optional category;
- helpful or not helpful;
- wrong-files or missing-files reason;
- likely domain;
- selected file paths, confidence levels, and direct/indirect relation;
- context snapshot timestamp and age.

`archpilot feedback export` writes `.archpilot/feedback-export.json` with hashed
paths by default. It does not include the raw task text. Nothing is uploaded.

## AGENTS.md behavior

Root-level `AGENTS.md` is user-owned content.

- By default, `analyze` writes `.archpilot/generated/AGENTS.md` and does not
  change the repository root.
- `--write-agents` allows root creation. `output.writeAgentsFile: true` also
  enables this behavior.
- If a root `AGENTS.md` already exists, ArchPilot never overwrites or merges it.
  It writes the generated copy and explains where the copy is.
- If ArchPilot created the root file earlier, the generated marker is detected.
  The file is updated only when root writes are enabled.
- A user-edited file without the marker is never overwritten.
- `--force` on `init` replaces only `.archpilot/config.json`.

## SQLite behavior

The index is a rebuildable cache. The repository remains the source of truth.

1. **Native `better-sqlite3`** is preferred. It is loaded lazily, so a broken
   native binding does not stop the fallback.
2. **Built-in `node:sqlite`** is used when the native binding cannot load or
   open the database. It requires Node.js 22.5 or newer.
3. **Clear error** when neither backend works. The message includes the database
   path, each attempted backend and its error, the detected Node.js version, and
   the suggested fix.

Node.js 20 has no `node:sqlite` fallback. It needs a working `better-sqlite3`
binding. If npm blocks install scripts on Node.js 20, approve the
`better-sqlite3` install script or use Node.js 22.5 or newer.

## Install

```bash
npm install --global archpilot
archpilot --version
archpilot doctor
```

From a source checkout:

```bash
npm ci
npm run build
npm link
archpilot --version
```

Requirements: Node.js 20 or newer. Node.js 22.12 or newer is recommended.
Git is optional; when present, ArchPilot uses it for root detection, recent
changes, and change checks.

## Development

```bash
npm ci
npm run typecheck
npm run lint
npm run format:check
npm run check:names
npm test
npm run build
npm run check:package
npm run verify:package
npm run evals
npm run bench
```

Development commands:

```text
npm run dev            Run the TypeScript CLI with tsx
npm run build          Build dist/cli.js with tsup
npm run typecheck      Type-check source, tests, and config
npm run lint           Run ESLint
npm run format         Format with Prettier
npm run format:check   Check formatting without writing
npm test               Run Vitest once
npm run test:watch     Run Vitest in watch mode
npm run check:names    Reject the old product-name spelling
npm run check:package  Inspect npm pack contents
npm run verify:package Build, pack, install in a clean project, and run the CLI
npm run evals          Run the fixture evaluation harness
npm run bench          Run small, medium, and large performance benchmarks
```

CI runs typecheck, lint, format check, naming check, tests, build, evaluation
harness, package inspection, and package validation on Node.js 20 and 22 for
Ubuntu and Windows. A separate job installs the packed tarball in a clean
project.

## Release

Version 0.2.0 is the current release candidate. Do not publish until every item
in [RELEASE.md](RELEASE.md) passes.

```bash
npm run typecheck
npm run lint
npm run format:check
npm run check:names
npm test
npm run build
npm run check:package
npm run verify:package
npm run evals
npm pack --dry-run
```

Do not run `npm publish` until the release checklist passes. The package name
was unclaimed on the public npm registry on 2026-12-14. Recheck
`npm view archpilot` before publishing.

## Known limitations

- Detection is heuristic. It can miss frameworks, symbols, routes, or risks.
- Ranking is lexical and structural. It does not use embeddings or semantic
  code understanding.
- Only TypeScript, JavaScript, Python, and Go are parsed for symbols.
- Nested `.gitignore` files are not processed.
- Secret detection and redaction are heuristic, not guarantees.
- The index stores metadata, imports, exports, symbols, flags, and a short
  redacted excerpt, not full file contents.
- Provider adapters exist, but no command sends repository data to a provider.
- Node.js 20 requires the native `better-sqlite3` binding on Linux. Windows with
  Node.js 20 is not tested because it needs a C++ build toolchain.
- Reports are static snapshots. Run `archpilot analyze` again after large
  changes.
- Git-based checks are skipped when Git is unavailable.
- The evaluation fixture is small and synthetic. It does not represent every
  repository layout.
- Performance numbers come from one machine and one generated workload.
- The CI workflow is configured for Windows and Linux. Other platforms are not
  verified.

## What still needs real users

The following claims are not proven by this repository:

- that ArchPilot reduces agent exploration time in real repositories;
- that it reduces wrong-file edits or duplicated code;
- that it improves test coverage;
- that developers save time or run it repeatedly;
- that users would be disappointed if it disappeared.

The evaluation harness and local feedback commands exist to measure these
questions. They do not answer them by themselves. Real-user evidence is still
required before ArchPilot should be described as a proven must-have.

## Contributing

1. Open an issue that describes the repository pattern or failure.
2. Add a focused test or fixture.
3. Keep detection deterministic and explain new heuristics in the code.
4. Run the release checks above.
5. Keep generated output stable so it can be snapshot-tested.
6. Do not add a required cloud service or an autonomous code-editing feature.

Small, evidence-based heuristics are preferred over broad claims.

## License

MIT. See [LICENSE](LICENSE).
