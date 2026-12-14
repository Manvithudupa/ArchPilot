# Release checklist

This checklist prepares a manual npm release. Do not publish automatically from
CI. Do not put npm tokens in the repository, logs, or generated reports.

Current candidate: `archpilot@0.2.0`.

## Before release

- [ ] Confirm the package name: `npm view archpilot`. On 2026-12-14 it returned
      `404 Not Found`, which means the name was unclaimed. Recheck before you
      publish; availability can change.
- [ ] Confirm the version in `package.json` is `0.2.0` or the intended next
      version.
- [ ] Review `README.md` against the current behavior, flags, exit codes,
      configuration, evaluation results, and performance table.
- [ ] Confirm `.archpilot` is the only internal directory name. Run
      `npm run check:names`.
- [ ] Inspect package contents: `npm pack --dry-run` and
      `npm run check:package`.
- [ ] Confirm the tarball has no `tests/`, `fixtures/`, `examples/`, `evals/`,
      `benchmarks/`, `src/`, local databases, `.env` files, API keys,
      development configuration, or `node_modules`.
- [ ] Confirm `LICENSE` is included.
- [ ] Review the generated demo output in `examples/demo-repo` for irrelevant
      or misleading files.
- [ ] Confirm existing `AGENTS.md` files are not overwritten.
- [ ] Confirm no secrets are present in the working tree or package.
- [ ] Confirm provider integrations are documented as adapters, not working
      features.
- [ ] Confirm no user, benchmark, or productivity claims are fabricated.
- [ ] Confirm the README still says which claims require real-user validation.

## Required checks

Run every command from a clean checkout:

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
npm pack --dry-run
```

All checks must pass. Do not publish if any check fails.

- [ ] Typecheck passes.
- [ ] Lint passes.
- [ ] Format check passes.
- [ ] Naming check passes.
- [ ] Tests pass with zero failures. Backend-specific skips are allowed only for
      an unavailable backend and must be visible in the test output.
- [ ] Build passes.
- [ ] Package inspection passes.
- [ ] The packed tarball installs and runs in a clean temporary project.
- [ ] Evaluation harness passes and stays within the stored baseline rules.
- [ ] Benchmark completes and its results are recorded.
- [ ] CI passes on Node.js 20 and 22 for the configured platforms.
- [ ] `npm pack` was inspected manually once more.
- [ ] No accidental old product-name spelling remains. The migration warning is
      the only intentional reference.

## Smoke test the new workflow

In a temporary copy of `examples/demo-repo`:

```bash
archpilot init
archpilot analyze
archpilot context "Add OAuth login"
archpilot readiness "Add OAuth login"
archpilot context-diff "Add OAuth login"
archpilot feedback helpful
archpilot feedback export
archpilot context "Add WebSocket support for live cursors"
```

- [ ] Context shows Read first, Review if relevant, and Probably unrelated.
- [ ] Task interpretation and likely domain are visible.
- [ ] Every read-first file has evidence and a confidence label.
- [ ] The unrelated task returns no read-first files.
- [ ] Readiness lists missing information when evidence is absent.
- [ ] Context diff compares the saved snapshot without overwriting it.
- [ ] Feedback stays local and the export contains no source or raw task text.
- [ ] The generated prompt includes tests and verification commands where
      available.

## Git preparation

- [ ] Review `git status` and `git diff`.
- [ ] Commit the release changes.
- [ ] Create a tag for the candidate version, for example `v0.2.0`. Do not push
      it until you approve the publish.
- [ ] Confirm the package version and tag name match.

## npm preparation

- [ ] Log in to npm with the account that owns the package.
- [ ] Enable two-factor authentication for the account and for publishing.
- [ ] Confirm the registry: `npm config get registry` returns
      `https://registry.npmjs.org/`.
- [ ] Confirm you are not using a shared token from a repository file.
- [ ] Run `npm whoami` and check the account name.
- [ ] Review the exact publish command before you run it.

## Publish

Only after every box above is checked:

```bash
npm version patch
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
npm publish
```

Notes:

- `npm version patch` creates a commit and tag. Use `npm version patch
--no-git-tag-version` if you want to tag manually.
- `prepublishOnly` runs typecheck, lint, format check, tests, build, and the
  evaluation harness. Keep it enabled.
- Publish with two-factor authentication.
- Do not use `--force` or skip checks.
- Do not publish from an untested tarball.

## After publish

- [ ] Confirm the registry shows the new version: `npm view archpilot version`.
- [ ] Install the published package in a clean directory and run
      `archpilot --version`, `init`, `analyze`, `context`, `readiness`,
      `context-diff`, `feedback`, `verify`, and `doctor`.
- [ ] Create a GitHub release from the tag and attach the tested tarball.
- [ ] Record known limitations, the SQLite fallback behavior, and the fact that
      real-user validation is still required in the release notes.
- [ ] Revoke any temporary credentials created for testing.

## Rollback

If the published package is broken:

1. Do not unpublish immediately; npm limits unpublishing.
2. Deprecate the version with a clear message:
   `npm deprecate archpilot@<version> "Broken release: <reason>"`.
3. Publish a patch release with the fix.
4. Update the GitHub release notes and README if behavior changed.
