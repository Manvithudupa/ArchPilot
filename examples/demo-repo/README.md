# Demo Team API

A small Express API used to demonstrate ArchPilot on a repository that looks
like a real service. It has routes, services, models, shared helpers, migrations,
and tests.

## Layout

- `src/routes/` HTTP handlers. Keep them thin.
- `src/services/` business logic.
- `src/models/` data shapes.
- `src/lib/` shared helpers, including permissions and CSV export.
- `src/middleware/` request validation.
- `migrations/` SQL migrations.
- `tests/` Vitest tests.

## Rules

- Validate request bodies before calling a service.
- Send email through `src/lib/email.ts`.
- Keep route handlers thin and put business logic in `src/services/`.
- Add or update a Vitest test for every behavior change.
- Never commit real credentials. The `.env` file is local only; `.env.example`
  holds fake placeholders.

## Checks

```bash
npm run typecheck
npm run lint
npm test
```

## Try ArchPilot

Copy this directory to a temporary location so generated files do not pollute
the fixture:

```bash
cp -R examples/demo-repo /tmp/archpilot-demo
cd /tmp/archpilot-demo
archpilot init
archpilot analyze
archpilot context "Add OAuth login"
archpilot readiness "Add OAuth login"
```

Useful tasks:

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
files and no high-confidence matches.

The fixture is synthetic. It is used by the evaluation harness and golden
context tests. It is not a user study and it does not prove productivity gains.
