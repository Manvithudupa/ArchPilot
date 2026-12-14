# Demo Team API

A small Express API used to test ArchPilot on a repository that looks like a
real service. It has routes, services, models, shared helpers, and tests.

## Layout

- `src/routes/` HTTP handlers. Keep them thin.
- `src/services/` business logic.
- `src/models/` data shapes.
- `src/lib/` shared helpers.
- `tests/` Vitest tests.

## Rules

- Validate request bodies before calling a service.
- Send email through `src/lib/email.ts`.
- never commit real credentials. The `.env` file is local only; `.env.example` holds fake placeholders.

## Checks

```bash
npm run typecheck
npm run lint
npm test
```
