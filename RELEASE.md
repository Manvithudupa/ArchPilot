# Release checklist

This checklist prepares a manual npm release. Do not publish automatically from
CI. Do not put npm tokens in the repository, logs, or generated reports.

Current candidate: `archpilot@0.1.0`.

## Before release

- [ ] Confirm the package name: `npm view archpilot`. On 2026-12-14 it returned
      `404 Not Found`, which means the name was unclaimed. Recheck before you
      publish; availability can change.
- [ ] Confirm the version in `package.json` is `0.1.0` or the intended next
      version.
- [ ] Review `README.md` against the current behavior, flags, exit codes, and
      configuration.
- [ ] Confirm `.archpilot` is the only internal directory name. Run
      `npm run check:names`.
- [ ] Inspect package contents: `npm pack --dry-run` and
      `npm run check:package`.
- [ ] Confirm the tarball has no `tests/`, `fixtures/`, `examples/`, `src/`,
      local databases, `.env` files, API keys, development configuration, or
      `node_modules`.
- [ ] Confirm `LICENSE` is included.
- [ ] Review the generated demo output in `examples/demo-repo` for irrelevant
      or misleading files.
- [ ] Confirm existing `AGENTS.md` files are not overwritten.
- [ ] Confirm no secrets are present in the working tree or package.
- [ ] Confirm provider integrations are documented as adapters, not working
      features.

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
npm pack --dry-run
npm run check:package
npm run verify:package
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
- [ ] CI passes on Node.js 20 and 22 for the configured platforms.
- [ ] `npm pack` was inspected manually once more.
- [ ] No accidental old product-name spelling remains. The migration warning is
      the only intentional reference.

## Git preparation

- [ ] Review `git status` and `git diff`.
- [ ] Commit the release changes.
- [ ] Create a tag for the candidate version, for example `v0.1.0`. Do not push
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
npm test
npm run build
npm pack --dry-run
npm publish
```

Notes:

- `npm version patch` creates a commit and tag. Use `npm version patch
--no-git-tag-version` if you want to tag manually.
- `prepublishOnly` runs typecheck, lint, format check, tests, and build. Keep it
  enabled.
- Publish with two-factor authentication.
- Do not use `--force` or skip checks.
- Do not publish from an untested tarball.

## After publish

- [ ] Confirm the registry shows the new version: `npm view archpilot version`.
- [ ] Install the published package in a clean directory and run
      `archpilot --version`, `init`, `analyze`, `context`, `verify`, and
      `doctor`.
- [ ] Create a GitHub release from the tag and attach the tested tarball.
- [ ] Record known limitations and the SQLite fallback behavior in the release
      notes.
- [ ] Revoke any temporary credentials created for testing.

## Rollback

If the published package is broken:

1. Do not unpublish immediately; npm limits unpublishing.
2. Deprecate the version with a clear message:
   `npm deprecate archpilot@<version> "Broken release: <reason>"`.
3. Publish a patch release with the fix.
4. Update the GitHub release notes and README if behavior changed.
