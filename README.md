# ArchPilot

Give your AI coding agent a map before it changes your code.

ArchPilot is a local-first command-line tool. It reads a repository, builds a
small SQLite index, and writes task-specific context for AI coding agents. It
does not modify source code and it does not require an account or an API key.

The main question ArchPilot answers:

> Which files should my AI coding agent read first for this task, and why?

## What ArchPilot does

- Detects languages, frameworks, package managers, test tools, and manifests.
- Builds a rebuildable local index in `.archpilot/`.
- Generates `architecture.md` and `conventions.md` with evidence and confidence.
- Ranks repository files for a task with deterministic lexical and structural
  signals.
- Labels every selected file with a score, reasons, evidence, confidence
  (`high`, `medium`, `low`), and a direct or indirect relationship.
- Writes Markdown context and change-impact plans that an agent can read.
- Provides heuristic checks through `verify` and environment diagnostics through
  `doctor`.
- Keeps user-owned `AGENTS.md` files safe.

## What ArchPilot does not do

- It does not edit source files, commit, open pull requests, or approve changes.
- It does not prove correctness, security, or production readiness.
- It does not provide semantic code understanding. Ranking is lexical and
  structural, not embedding-based.
- It does not run tests or trace runtime behavior.
- It does not send repository data to an AI provider. No command in version
  0.1.0 makes a provider request. Provider adapters exist for future work only.
- It does not guarantee that secrets are found. Redaction is heuristic.
- It does not merge an existing `AGENTS.md`.

## Requirements

- Node.js 20 or newer.
- npm, pnpm, Yarn, or Bun for a source checkout.
- Git is optional. When present, ArchPilot uses it for root detection, recent
  changes, and change checks.
- SQLite is required for the local index. See
  [SQLite behavior](#sqlite-behavior).

CI runs Node.js 20 on Ubuntu and Node.js 22 on Ubuntu and Windows. Node.js 20
has no built-in SQLite fallback and needs the native `better-sqlite3` binding.
Windows with Node.js 20 is not covered: `better-sqlite3` has no prebuilt binary
for that combination, so it needs a full C++ build toolchain.

Node.js 20 is end-of-life. Use Node.js 22.12 or newer unless you must support
older systems. Node.js 22.5 and newer can use the built-in `node:sqlite` module
instead of the native binding.

## Install

```bash
npm install --global archpilot
```

Verify the installation:

```bash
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

## Five-minute quick start

```bash
cd my-project
archpilot init
archpilot analyze
archpilot context "Add OAuth login"
archpilot plan "Add team invitations"
archpilot verify
archpilot doctor
```

### 1. Initialize

```bash
archpilot init
```

Expected output:

```text
ArchPilot initialized in this repository.
Created .archpilot/config.json
Created .archpilot/index/
Created .archpilot/generated/
Created .archpilot/reports/
Created .archpilot/.gitignore
Run `archpilot analyze` to scan the project.
```

`init` creates the `.archpilot` directory. It does not delete user files. It
does not replace an existing `.archpilot/config.json` unless you pass `--force`.

### 2. Analyze

```bash
archpilot analyze
```

Expected output (counts depend on the repository):

```text
ArchPilot is analyzing your repository...

Detected: TypeScript, Express, Vitest
Scanned: 12 source files
Found: 4 test files
Found: 3 likely API routes
Found: 10 package scripts and dependencies
Ignored: .archpilot

Generated:
  .archpilot/reports/architecture.md
  .archpilot/reports/conventions.md
  .archpilot/generated/AGENTS.md

Analysis completed in 0.4s.
```

`analyze` builds the local index and writes Markdown reports. It also writes a
generated `AGENTS.md` copy under `.archpilot/generated/` by default. Use
`--write-agents` to create or update the root `AGENTS.md` when that is safe.

Use `--full` to ignore modification-time shortcuts and rescan every eligible
file.

### 3. Get task context

```bash
archpilot context "Add OAuth login"
```

Expected output:

```text
Task context generated.

Task: Add OAuth login
Relevant files: 2 (high 2, medium 0)
Related tests: 1
Risk areas: Authentication and permissions
Minimum relevance score: 3
Provider: none (local only)

Written to: .archpilot/generated/add-oauth-login.md
```

The Markdown file contains:

- The task and repository summary.
- Ranked files with role, score, confidence, direct or indirect relationship,
  reasons, evidence, and why each file may be relevant.
- Possible files for review only when nothing passes the threshold.
- Exported symbols, reusable patterns, repository rules, related tests, risk
  areas, and protected files.
- An implementation sequence, verification commands, and a copy-paste prompt
  for an agent.

If no file has meaningful relevance, the command says so:

```text
No strongly relevant files were found.
Relevant files: 0
Possible files for review: 2 (low confidence)
```

Low-confidence candidates are never presented as strong matches. They appear
under `Possible files for review` in the Markdown. Use
`--include-low-confidence` to include them in the selected list, where they stay
labeled `low`.

ArchPilot does not copy whole source files into context. It stores a short,
redacted excerpt for local ranking only.

### 4. Make a plan

```bash
archpilot plan "Refactor the payment service"
```

The plan reports estimated affected files, files that import them, related
tests, configuration and schema files, architectural boundaries, duplicate
utilities, risk areas, and verification steps. It labels all impact findings as
estimates. It never edits source files.

### 5. Verify basic rules

```bash
archpilot verify
```

`verify` reports `error`, `warning`, and `info` findings. It checks required
files, test conventions, naming patterns, direct database access in route
handlers, new dependencies, large change sets, duplicate utilities, and
verification commands.

Each heuristic finding includes a confidence label where applicable. The check
does not prove that code is secure, correct, or ready for production.

### 6. Check the installation

```bash
archpilot doctor
```

`doctor` checks Node.js, configuration, directories, index readability, backend
selection, permissions, Git, provider configuration (without printing secrets),
and generated-file access. Every failed check includes a suggested fix.

## Command reference

### `archpilot init`

```text
--force     Replace .archpilot/config.json only
--json      Return machine-readable JSON only
--no-color  Disable color
--verbose   Show diagnostic output
```

Detects the Git repository root when possible, then falls back to the current
directory. Creates the ArchPilot directories and a starter
`.archpilot/.gitignore`.

### `archpilot analyze`

```text
--full          Rescan all eligible files
--quiet         Print only errors and the final result
--write-agents  Create or update the root AGENTS.md when safe
--json          Return machine-readable JSON only
--no-color      Disable color
--verbose       Show diagnostic output
```

Scans incrementally. Files whose size and modification time did not change are
reused from the index. Ignored directories and sensitive files are not read as
source.

### `archpilot context <task...>`

```text
--max-files <number>       Maximum files to include (1-200)
--stdout                   Print Markdown instead of writing a file
--include-low-confidence   Include low-confidence files in the selected list
--json                     Return machine-readable JSON only
--no-color                 Disable color
--verbose                  Show diagnostic output
```

Ranks files deterministically from paths, file names, tokens, symbols, exports,
imports, related tests, directory roles, documentation text, dependencies, and
recent Git changes. Ties are broken by repository-relative path.

Example tasks:

```bash
archpilot context "Add OAuth login"
archpilot context "Add team invitations"
archpilot context "Refactor the payment service"
archpilot context "Add input validation"
```

### `archpilot plan <task...>`

```text
--max-files <number>       Maximum files to include (1-200)
--stdout                   Print the plan instead of writing a file
--include-low-confidence   Include low-confidence files in the estimates
--json                     Return machine-readable JSON only
--no-color                 Disable color
--verbose                  Show diagnostic output
```

Uses the same relevance threshold and confidence rules as `context`.

### `archpilot verify`

```text
--json      Return machine-readable JSON only
--no-color  Disable color
--verbose   Show diagnostic output
```

Exit codes:

```text
0  no error findings
1  one or more error findings
2  invalid configuration or environment
3  unexpected internal error
```

Warnings and observations do not cause exit code 1.

### `archpilot doctor`

```text
--json      Return machine-readable JSON only
--no-color  Disable color
--verbose   Show diagnostic output
```

Exit codes:

```text
0  no error checks failed
1  one or more error checks failed
2  invalid configuration or environment
3  unexpected internal error
```

### Global options

```text
-h, --help     Print help
-V, --version  Print the ArchPilot version
--json         Machine-readable JSON only
--no-color     Disable color (NO_COLOR is also respected)
--verbose      Verbose diagnostics, including stack traces on errors
```

JSON mode writes one JSON document to stdout. Human-readable progress messages
are suppressed. Errors in JSON mode include `ok: false`, a message, a hint when
available, and the exit code.

## Configuration

`archpilot init` writes:

```json
{
  "version": 1,
  "include": ["src/**", "app/**", "lib/**", "packages/**", "tests/**", "test/**"],
  "ignore": ["node_modules/**", "dist/**", "build/**", "coverage/**", ".next/**", ".archpilot/**"],
  "maxFileSizeKb": 500,
  "provider": {
    "name": "none"
  },
  "output": {
    "writeAgentsFile": false,
    "maxContextFiles": 20
  },
  "ranking": {
    "minRelevanceScore": 3
  }
}
```

| Field                       | Meaning                                                                                                                       |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `version`                   | Schema version. Must be `1`.                                                                                                  |
| `include`                   | Glob patterns for included files. Root manifests and entry points are always considered.                                      |
| `ignore`                    | Additional ignore patterns. `.gitignore` and `.archpilotignore` are also respected.                                           |
| `maxFileSizeKb`             | Files above this size are indexed as metadata only.                                                                           |
| `provider.name`             | `none`, `openai`, `anthropic`, or `ollama`. No version 0.1.0 command uses it.                                                 |
| `provider.baseUrl`          | Optional endpoint override for future provider use.                                                                           |
| `provider.model`            | Optional model name for future provider use.                                                                                  |
| `provider.maxTokens`        | Optional response limit for future provider use.                                                                              |
| `output.writeAgentsFile`    | Allow root `AGENTS.md` creation or update when the file is safe to manage. Defaults to `false`.                               |
| `output.maxContextFiles`    | Default file limit for `context` and `plan`.                                                                                  |
| `ranking.minRelevanceScore` | Minimum score for a strong match. Must be between 1 and 50. Defaults to `3`. Older configurations without this field use `3`. |

The configuration is validated. Invalid values produce an actionable error and
exit code 2.

If the include patterns match no source files, ArchPilot scans all supported
source files and prints a warning. This keeps unusual repository layouts useful
without hiding the behavior.

### Ignore behavior

ArchPilot reads the root `.gitignore` and an optional `.archpilotignore`. It
always ignores dependencies, build output, caches, coverage, `.git`, `.archpilot`,
the old pre-alpha ArchPilot directory, and common secret directories such as
`.ssh` and `.aws`.

Nested `.gitignore` files are not applied in version 0.1.0.

### Migration from an old directory

Pre-alpha builds used a misspelled internal directory. ArchPilot detects that old
directory and prints a clear warning. It never deletes, renames, or merges it.
Review the old data and rename it yourself if you want to keep it. New output
always uses `.archpilot`.

## How ranking works

Ranking is deterministic and local. Signals include:

1. Exact path and file-name matches.
2. Task token matches against paths, symbols, exports, and file text.
3. Symbol and export matches.
4. Import relationships, including files that import a strongly matched file.
5. Related tests from file names, test directories, and stored associations.
6. Directory roles such as route, service, model, component, and test.
7. Documentation references.
8. Package dependencies.
9. Recent Git changes.
10. Route-to-service and import-linked relationships that the parser can detect.

Rules that protect result quality:

- A file does not get a score only because it is a source file.
- Generic words such as `service` or `route` get only a small path weight, so
  "refactor the payment service" does not match every service.
- A file must reach `ranking.minRelevanceScore` and have at least one reason.
- Low-confidence files are excluded from the main list by default.
- Zero-relevance files are never used to fill the result.
- Ties are broken by repository-relative path, so snapshots are stable.

Confidence is a heuristic label, not a probability:

- `high`: direct match with a score of 10 or more.
- `medium`: score of 5 or more, or a strong indirect relation.
- `low`: below the strong range, or an indirect match with weak evidence.

## Reports and honesty

`architecture.md` separates content into:

- **Detected**: facts from files, manifests, and imports.
- **Suggested**: architectural interpretation from path heuristics.
- **Unknown**: what the static scan could not establish.
- **Needs human review**: high-risk paths and areas that need a person.

Architecture statements include evidence and confidence where practical.
`conventions.md` does the same for naming, imports, error handling, logging,
testing, validation, API responses, database access, and tooling.

ArchPilot does not invent frameworks, architecture, security properties,
database relationships, route behavior, test coverage, or production readiness.

## Supported languages and tools

Primary parsing support:

- TypeScript and JavaScript (`ts`, `tsx`, `mts`, `cts`, `js`, `jsx`, `mjs`, `cjs`).
- Python (`py`).
- Go (`go`).

Detection support:

| Area                  | Detection                                                                          |
| --------------------- | ---------------------------------------------------------------------------------- |
| Node package managers | npm, pnpm, Yarn, Bun                                                               |
| JavaScript tools      | Next.js, React, Vite, Express, NestJS, Fastify, Vue, SvelteKit, Koa, Angular, Expo |
| Data and validation   | Prisma, SQLAlchemy, Pydantic, Zod usage in source files                            |
| Tests                 | Vitest, Jest, Go test, Pytest                                                      |
| Python                | FastAPI, Django, Flask, Pytest                                                     |
| Go                    | Go modules, Gin, Echo, Fiber                                                       |

Manifests and configuration are detected from `package.json`, `tsconfig.json`,
`pyproject.toml`, `requirements.txt`, `setup.py`, `go.mod`, lockfiles, framework
config files, and common test config files.

Other languages do not cause a failure. ArchPilot reports file statistics and
basic directory information, but does not parse symbols from unsupported files.

## SQLite behavior

The index is a rebuildable cache. The repository remains the source of truth.

All production code opens the index through one function, `openIndex`. Both
backends use the same schema and behavior.

1. **Native `better-sqlite3`** is preferred. The module is loaded lazily, so a
   broken native binding does not stop the fallback.
2. **Built-in `node:sqlite`** is used when the native binding cannot load or
   open the database. This covers npm installs with blocked install scripts and
   broken native bindings. It requires Node.js 22.5 or newer.
3. **Clear error** when neither backend works. The message includes the
   database path, each attempted backend and its error, the detected Node.js
   version, and the exact suggested fix. Full native stack traces appear only
   with `--verbose`.

Missing database directories are created. A malformed database produces a
clear error that names both backends. Delete the file and run
`archpilot analyze --full` to rebuild it.

Node.js 20 has no `node:sqlite` fallback. It needs a working `better-sqlite3`
binding. If npm blocks install scripts on Node.js 20, approve the
`better-sqlite3` install script or use Node.js 22.5 or newer.

## Privacy and security

ArchPilot is local-first.

- No analytics and no account.
- No command sends repository data to a provider in version 0.1.0.
- Generated reports and context stay inside `.archpilot/` except when you enable
  root `AGENTS.md` writes.
- `.env`, `.env.*`, `.npmrc`, `.netrc`, private key files, credential files, and
  similar sensitive files are never read as source.
- Sensitive directories such as `.ssh`, `.aws`, and `.gnupg` are skipped.
- Token-like values, API keys, private key blocks, password assignments, and URL
  credentials are redacted before generated output is written.
- Entire source files are not copied into context. Only a short redacted excerpt
  is stored for local ranking.

Secret detection is heuristic. It is not a guarantee. Review generated files
before you share them.

### Provider boundary

Provider adapters exist behind a small interface. No version 0.1.0 command calls
them. If a future command uses a provider, selected excerpts may be sent to that
provider. API keys are read from environment variables only:

| Provider             | Environment variable                       |
| -------------------- | ------------------------------------------ |
| OpenAI-compatible    | `ARCHPILOT_API_KEY` or `OPENAI_API_KEY`    |
| Anthropic-compatible | `ARCHPILOT_API_KEY` or `ANTHROPIC_API_KEY` |
| Ollama               | No API key                                 |

Never put secrets in `.archpilot/config.json`. `doctor` prints provider names,
models, and endpoints, but never API key values.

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

## Demo output

The repository includes a realistic demo at `examples/demo-repo`. Copy it to a
temporary directory before you analyze it so generated files do not pollute the
source tree.

Example task context:

```markdown
# Task Context

## Task

Add OAuth login

## Relevant files

### `src/services/auth-service.ts`

- Confidence: **high**
- Score: 43.1
- Relationship: direct
- Role: service
- Why included: exports a symbol that matches "oauth"
- Why included: path segment matches "auth"
- Why included: file name matches "auth"
- Evidence: `export:startOAuthLogin`, `text:oauth`,
  `path:src/services/auth-service.ts`
- Why it may be relevant: exports a symbol that matches "oauth"; path segment
  matches "auth"; file name matches "auth"

## Ranking method

- Minimum relevance score: 3
- Ties are broken by repository-relative path, so output is stable.
- A source file does not receive relevance only because it is a source file.

## Related tests and test conventions

- `tests/auth-service.test.ts`: tests `src/services/auth-service.ts`
```

Scores depend on file contents. The structure and labels are stable.

## Development setup

```bash
git clone <repository-url>
cd archpilot
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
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
```

## Testing

Unit tests cover configuration, validation, root detection, ignore patterns,
language and manifest detection, test-file detection, slug generation, secret
redaction, ranking, confidence selection, report generation, naming, and exit
codes.

Integration tests create temporary repositories for:

- The full TypeScript workflow.
- A Python workflow with FastAPI and Pytest.
- An unsupported-language repository.
- An empty repository.
- A malformed configuration.
- Ignored directories and sensitive files.
- Existing and generated `AGENTS.md` files.
- An unusual repository layout that triggers the include fallback.
- A realistic demo repository with routes, services, models, tests, and tasks.

SQLite tests use `openIndex` for shared behavior. Backend-specific tests skip
only the backend that is genuinely unavailable. There are also tests for
fallback behavior, missing directories, malformed databases, and the
unavailable-backend error.

The package validation script installs the packed tarball into a clean temporary
project and runs:

```text
archpilot --version
archpilot --help
archpilot init
archpilot analyze
archpilot context "Add a feature"
archpilot verify
archpilot doctor
```

## CI and packaging

GitHub Actions is configured at `.github/workflows/ci.yml`. It runs typecheck,
lint, format check, naming check, tests, build, package inspection, and package
content validation on Node.js 20 and 22 for Ubuntu and Windows. A separate job
installs the packed tarball in a clean project.

CI must pass before a release. Node.js 20 and 22 are in the matrix; do not treat
other Node.js versions as verified until CI covers them.

The npm package contains only:

```text
dist/
README.md
LICENSE
package.json
```

Tests, fixtures, examples, local databases, `.env` files, source files,
development configuration, and `node_modules` are excluded by the `files` field
and checked by `npm run check:package`.

## Release

Version 0.1.0 is the current release candidate.

```bash
npm version patch
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm pack --dry-run
npm publish
```

Do not run `npm publish` until every item in [RELEASE.md](RELEASE.md) passes.
The package name was unclaimed on the public npm registry on 2026-12-14.
Recheck `npm view archpilot` before publishing.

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
- Node.js 20 is end-of-life. Node.js 22.12 or newer is recommended.
- Reports are static snapshots. Run `archpilot analyze` again after large
  changes.
- Git-based checks are skipped when Git is unavailable.
- The CI workflow is configured for Windows and Linux. Run it before release.
  Other platforms are not verified.

## Contributing

1. Open an issue that describes the repository pattern or failure.
2. Add a focused test or fixture.
3. Keep detection deterministic and explain new heuristics in the code.
4. Run `npm run typecheck`, `npm run lint`, `npm run format:check`, and
   `npm test`.
5. Keep generated output stable so it can be snapshot-tested.
6. Do not add a required cloud service or an autonomous code-editing feature.

Small, evidence-based heuristics are preferred over broad claims.

## License

MIT. See [LICENSE](LICENSE).
