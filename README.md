# ArchPilot

Give your AI coding agent a map before it changes your code.

ArchPilot is a local-first command-line tool that analyzes an existing repository and generates focused context for AI coding agents. It detects project structure, languages, frameworks, dependencies, conventions, tests, and risk areas. It does not modify your source code.

## Why ArchPilot

AI coding agents often produce code that looks correct in isolation but does not fit the repository around it. ArchPilot gives the agent repository-specific files, rules, tests, and checks before it starts.

The core works without an AI provider, an account, or an API key.

## Requirements

- Node.js 20 or newer.
- npm (or pnpm / Yarn for a source checkout).
- Git is optional. ArchPilot uses it for repository-root detection and change checks when available.
- SQLite: ArchPilot prefers the native `better-sqlite3` binding. On Node.js 22.5 or newer it falls back to the built-in `node:sqlite` module when the native binding is unavailable, including when npm blocks install scripts. Node.js 20 needs the `better-sqlite3` install script to run.

## Install

```bash
npm install --global archpilot
```

Check the installation:

```bash
archpilot --version
archpilot doctor
```

You can also run it from a local checkout with `npm link`.

## Five-minute quick start

```bash
cd my-project
archpilot init
archpilot analyze
archpilot context "Add team invitations"
archpilot plan "Refactor the payment service"
archpilot verify
archpilot doctor
```

### 1. Initialize

```bash
archpilot init
```

Expected result:

```text
ArchPilot initialized in this repository.
Created .archipilot/config.json
Created .archipilot/index/
Created .archipilot/generated/
Created .archipilot/reports/
Created .archipilot/.gitignore
Run `archpilot analyze` to scan the project.
```

`init` never deletes user files. It does not replace an existing `.archipilot/config.json` unless you pass `--force`.

### 2. Analyze

```bash
archpilot analyze
```

Expected result (counts depend on the repository):

```text
ArchPilot is analyzing your repository...

Detected: TypeScript, Next.js, Prisma, Vitest
Scanned: 184 source files
Found: 31 test files
Found: 18 likely API routes
Found: 42 package scripts and dependencies
Ignored: node_modules, .next, coverage

Generated:
  .archipilot/reports/architecture.md
  .archipilot/reports/conventions.md
  AGENTS.md

Analysis completed in 2.8s.
```

`analyze` builds a local SQLite index and writes readable Markdown reports. Use `--full` to ignore modification-time shortcuts and rescan every eligible file.

### 3. Get task context

```bash
archpilot context "Add team invitations"
```

Expected result:

```text
Task context generated.

Task: Add team invitations
Relevant files: 9
Related tests: 4
Risk areas: email delivery, team permissions
Provider: none (local only)

Written to: .archipilot/generated/add-team-invitations.md
```

The file contains a task statement, repository summary, ranked files with reasons, exported symbols, reusable patterns, repository rules, related tests, risk areas, protected files, an implementation sequence, verification commands, and a copy-paste prompt for an AI coding agent.

### 4. Make a plan

```bash
archpilot plan "Refactor the payment service"
```

The plan reports likely affected files, files that import them, tests, configuration and schema files, architectural boundaries, duplicate utilities, high-risk areas, and verification steps. It does not edit source files.

### 5. Verify basic rules

```bash
archpilot verify
```

`verify` reports `error`, `warning`, and `info` findings. It checks project files, test conventions, naming patterns, direct database access in route handlers, new dependencies, large change sets, duplicate utilities, and validation commands.

It is a heuristic check. It does not prove that code is secure, correct, or production-ready.

## Generated files

```text
.archipilot/
├── config.json
├── .gitignore
├── index/
│   ├── archpilot.sqlite
│   └── summary.json
├── generated/
│   ├── <task-slug>.md
│   └── AGENTS.md          # only when AGENTS.md already exists
└── reports/
    ├── architecture.md
    └── conventions.md
AGENTS.md                  # created by analyze when absent
```

The local index is a rebuildable cache. The repository remains the source of truth.

`architecture.md` contains detected languages, frameworks, package manager, top-level directories, likely layers, entry points, code areas, import observations, high-risk paths, and unknowns.

`conventions.md` separates detected rules, suggested rules, and unknowns. It covers naming, file organization, imports, error handling, logging, testing, validation, API responses, database access, formatting/linting/typecheck commands, TypeScript strictness, and existing AI instruction files.

### Existing AGENTS.md files

ArchPilot does not silently overwrite a user-owned `AGENTS.md`.

- If `AGENTS.md` does not exist, `analyze` creates it with a clear generated marker.
- If ArchPilot created the file earlier, `analyze` updates it.
- If you already have an `AGENTS.md`, ArchPilot leaves it unchanged and writes `.archipilot/generated/AGENTS.md` instead. It prints a warning that tells you where the copy is.
- Set `"writeAgentsFile": false` in the configuration to disable this behavior.

## Commands

### `archpilot init`

```text
--force     Replace .archipilot/config.json only
--json      Return machine-readable output
```

Detects the Git repository root when possible, then falls back to the current directory. Creates the ArchPilot directories and a starter `.archipilot/.gitignore`.

### `archpilot analyze`

```text
--full      Rescan all eligible files
--quiet     Print only errors and the final result
--json      Return machine-readable output
```

Scans incrementally. Files whose size and modification time did not change are reused from the index. Ignored directories and sensitive files are not read as source.

### `archpilot context <task>`

```text
--max-files <number>   Maximum files to include (1-200)
--stdout               Print Markdown instead of writing a file
--json                 Return machine-readable metadata
```

Ranks files deterministically from paths, file names, symbols, imports, exports, local text matches, directory roles, recent Git changes, and test associations. Each selected file has at least one reason when evidence exists.

### `archpilot plan <task>`

```text
--max-files <number>   Maximum files to include (1-200)
--stdout               Print Markdown instead of writing a file
--json                 Return machine-readable metadata
```

Labels all impact findings as estimates. No source files are modified.

### `archpilot verify`

Exit codes:

```text
0   No errors were found
1   One or more errors were found
2   ArchPilot could not run because of invalid configuration or environment
```

Warnings and observations do not cause exit code 1.

### `archpilot doctor`

Checks Node.js, the ArchPilot version, repository detection, configuration, index readability, directory permissions, Git, provider configuration (without printing secrets), and generated-file writability.

Exit codes: `0` when no error check fails, `1` when an error check fails.

### Global options

```text
--help
--version
--verbose
--json
--no-color
```

## Example generated context

The file is longer than this excerpt. The copy-paste prompt at the end is written for an agent.

```markdown
# Task Context

## Task

Add team invitations

## Relevant files

### `src/services/invitation-service.ts`

- Role: service
- Why included: path matches "invitation"
- Why included: exports a matching symbol

## Related tests and test conventions

- `tests/invitation-service.test.ts`: tests `src/services/invitation-service.ts`
- Test command: `npm run test`

## Suggested verification commands

- `npm run test`
- `npm run typecheck`
- `npm run lint`
- `archpilot verify`

## Copy-paste prompt for an AI coding agent

You are an AI coding agent working in the demo repository.

Task: Add team invitations

Read these files before you change code:
- `src/services/invitation-service.ts` (service)
...
```

ArchPilot does not copy whole source files into context. It includes paths, roles, reasons, exported symbols, rules, and short redacted excerpts for local ranking only.

## Supported repositories

Primary parsing support:

- TypeScript and JavaScript (`ts`, `tsx`, `js`, `jsx`, `mjs`, `cjs`).
- Python (`py`).
- Go (`go`).

Detected ecosystems and tools include:

| Area | Detection |
| --- | --- |
| Node | npm, pnpm, Yarn, Bun |
| JavaScript frameworks | Next.js, React, Vite, Express, NestJS, Fastify, Vue, SvelteKit, Koa, Angular, Expo |
| Data and validation | Prisma, SQLAlchemy, Pydantic, Zod file scanning |
| Tests | Vitest, Jest, `go test`, Pytest |
| Python | FastAPI, Django, Flask, Pytest |
| Go | Go modules, Gin, Echo, Fiber |

Manifests and configuration files are detected from `package.json`, `tsconfig.json`, `pyproject.toml`, `requirements.txt`, `setup.py`, `go.mod`, lockfiles, framework config files, and common test config files.

Other languages do not cause a failure. ArchPilot still reports file statistics and basic directory information. Files in unsupported languages are not parsed for symbols.

## How ranking works

Ranking is deterministic and provider-free. Signals include:

1. Exact and partial path and file-name matches.
2. Exported and declared symbol matches.
3. Import relationships.
4. Redacted local text matches.
5. Directory roles such as route, service, model, component, and test.
6. Test associations from file names and test directories.
7. Recently changed files when Git data is available.
8. Documentation and configuration relevance.

Ties are broken by repository-relative path. The context file explains why each file was selected. `--max-files` limits the selection.

## Privacy and security

ArchPilot is local-first by default.

- No source code leaves your computer unless a provider call is explicitly made.
- No analytics are collected.
- No account is required.
- No API key is required.
- Generated reports and context stay inside `.archipilot/` (plus `AGENTS.md`).

ArchPilot:

- Never prints API keys.
- Skips `.env*`, private keys, credential files, `.npmrc`, and similar sensitive files.
- Redacts token-like values before writing generated output.
- Does not copy entire large files into context.
- Stores only a short redacted excerpt for local text ranking.

Secret detection is heuristic. It is not a guarantee. Review generated files before you share them.

### Optional AI provider boundary

The configuration accepts `provider.name` values `none`, `openai`, `anthropic`, and `ollama`. Provider code is isolated behind a small interface. Version 0.1 commands do not make provider requests: `analyze`, `context`, `plan`, `verify`, and `doctor` run fully locally.

If provider calls are added or used, repository excerpts may be sent to that provider. The provider name, model, and base URL are shown by `doctor`, and prompts are redacted first. API keys are read from environment variables only:

| Provider | Environment variable |
| --- | --- |
| OpenAI-compatible | `ARCHPILOT_API_KEY` or `OPENAI_API_KEY` |
| Anthropic-compatible | `ARCHPILOT_API_KEY` or `ANTHROPIC_API_KEY` |
| Ollama | No API key |

Never put secrets in `.archipilot/config.json`.

## Configuration

`archpilot init` writes:

```json
{
  "version": 1,
  "include": [
    "src/**",
    "app/**",
    "lib/**",
    "packages/**",
    "tests/**",
    "test/**"
  ],
  "ignore": [
    "node_modules/**",
    "dist/**",
    "build/**",
    "coverage/**",
    ".next/**",
    ".archipilot/**"
  ],
  "maxFileSizeKb": 500,
  "provider": {
    "name": "none"
  },
  "output": {
    "writeAgentsFile": true,
    "maxContextFiles": 20
  }
}
```

| Field | Meaning |
| --- | --- |
| `version` | Schema version. Must be `1`. |
| `include` | Glob patterns for included files. Root manifests and entry points are always considered. |
| `ignore` | Additional ignore patterns. `.gitignore` and `.archipilotignore` are also respected. |
| `maxFileSizeKb` | Files above this size are indexed as metadata only. |
| `provider.name` | `none`, `openai`, `anthropic`, or `ollama`. |
| `provider.baseUrl` | Optional endpoint override. |
| `provider.model` | Optional model name. |
| `provider.maxTokens` | Optional response limit for provider calls. |
| `output.writeAgentsFile` | Create or update the generated `AGENTS.md` when safe. |
| `output.maxContextFiles` | Default file limit for `context` and `plan`. |

The configuration is validated. Invalid values produce an actionable error and exit code 2.

If the include patterns match no source files, ArchPilot scans all supported source files and prints a warning. This keeps unusual repository layouts useful without hiding the behavior.

### Ignore behavior

ArchPilot reads the root `.gitignore` and an optional `.archipilotignore`. It also always ignores dependencies, build output, caches, coverage, `.git`, and `.archipilot`. Nested `.gitignore` files are not applied in version 0.1.

## Development setup

```bash
git clone <repository-url>
cd archpilot
npm install
npm run typecheck
npm test
npm run build
npm link
archpilot --version
```

Development commands:

```text
npm run dev          Run the TypeScript CLI with tsx
npm run build        Build dist/cli.js with tsup
npm test             Run Vitest once
npm run test:watch   Run Vitest in watch mode
npm run typecheck    Type-check source and tests
npm pack --dry-run   Inspect the published package contents
```

Before publishing, `prepublishOnly` runs typecheck, tests, and the build.

If npm blocks native install scripts (npm 12 and newer `allowScripts` policy), the CLI falls back to `node:sqlite` on Node.js 22.5 or newer. On Node.js 20, approve `better-sqlite3` so its native binding can build. `esbuild` approval is only needed for local development and builds.

## Testing

Tests use Vitest. Unit tests cover configuration, validation, root detection, ignore patterns, language and manifest detection, test-file detection, slug generation, secret redaction, ranking, report generation, and exit codes.

Integration tests create temporary fixture repositories for:

- A TypeScript workflow with Next.js, Prisma, and Vitest.
- A Python workflow with FastAPI and Pytest.
- An unsupported-language repository.
- An empty repository.
- A malformed configuration.
- Ignored directories and a sensitive `.env` file.
- An existing user-owned `AGENTS.md`.
- An unusual repository layout that triggers the include fallback.
- CLI `--help`, `--version`, and JSON option placement.

The full flow is exercised: `init`, `analyze`, `context`, `plan`, `verify`, and `doctor`.

The scanner reads one file at a time and never joins the repository into one string. Incremental tests confirm unchanged files are reused from the index. A separate test covers the built-in `node:sqlite` index backend used when the native binding is unavailable.

## Dependencies

The dependency set is intentionally small:

| Dependency | Reason |
| --- | --- |
| `commander` | Stable CLI parsing, help, and global options. |
| `better-sqlite3` | Preferred local, rebuildable SQLite index without a server. Isolated behind the `RepositoryIndex` interface. Falls back to built-in `node:sqlite` on Node.js 22.5+ when the native binding is unavailable. |
| `picomatch` | `.gitignore` and include/ignore glob matching. |
| `chalk` | Terminal colors with `--no-color` support. |
| `tsup` | Small ESM production bundle with a CLI shebang. |
| `vitest` | Fast unit and integration tests. |
| `vite` | Peer dependency required by Vitest 5. Not used by the shipped CLI. |
| `tsx` | Run TypeScript directly during development. |

There is no hosted service, vector database, or required AI SDK.

## Known limitations

- Detection is heuristic. It can miss frameworks, symbols, routes, or risks.
- ArchPilot does not prove correctness, security, or production readiness.
- It never edits source code, commits, opens pull requests, or approves changes.
- Only TypeScript, JavaScript, Python, and Go are parsed for symbols. Other languages get file statistics only.
- The index stores file metadata, imports, exports, symbols, flags, and a short redacted excerpt, not full file contents.
- Ranking is lexical and structural. It does not use embeddings or semantic code understanding.
- Nested `.gitignore` files are not processed.
- Provider adapters exist, but no version 0.1 command sends repository data to a provider.
- An existing user-owned `AGENTS.md` is never merged automatically. Merge the generated copy yourself.
- Very large files above `maxFileSizeKb` are counted but not parsed.
- Node.js 20 requires the native `better-sqlite3` binding. Node.js 22.5+ can use the built-in `node:sqlite` fallback.
- The CLI was developed and tested on Windows with Node.js 24. It targets Node.js 20+ on Linux, macOS, and Windows, but those platforms should be exercised in CI before release.

## Contributing

1. Open an issue that describes the repository pattern or failure.
2. Add a focused test or fixture.
3. Keep detection deterministic and explain new heuristics in the code.
4. Run `npm run typecheck` and `npm test`.
5. Keep generated output stable so it can be snapshot-tested.
6. Do not add a required cloud service or an autonomous code-editing feature.

Small, evidence-based heuristics are preferred over broad claims.

## License

MIT. See [LICENSE](LICENSE).
