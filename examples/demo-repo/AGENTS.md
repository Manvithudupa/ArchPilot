# Demo repository rules

These rules are owned by the demo maintainers. ArchPilot must not change them.

- Keep route handlers thin and put business logic in `src/services/`.
- Validate every request body with `validateRequest` before calling a service.
- Send email only through `src/lib/email.ts`.
- Add or update a Vitest test for every behavior change.
