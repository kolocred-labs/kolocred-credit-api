# Changelog

All notable changes to this repo are recorded here. The format follows Keep a Changelog.

## [Unreleased]

### Added (M2 credit API)

- PostgreSQL schema and numbered migrations for lenders, consents, the access log, indexed circles, entries, finishes and the indexer cursor, applied at start-up under an advisory lock.
- SEP-10 sign-in at `GET /auth` and `POST /auth`, with HS256 session tokens and lender status re-read from the database on every request.
- `POST /consents`, `GET /consents` and `GET /lender/consents`: the versioned SEP-53 consent message, signature verification, lender registration, expiry within `CONSENT_MAX_DAYS` and a unique nonce per member.
- `npm run lender:add -- <address> <name>`.
- The `record` event indexer, with an RPC cursor, idempotent inserts on `(tx_hash, event_index)` and a retention-gap error.
- `GET /members/:address/summary`, which simulates `record.summary(member)`, adds indexed history and circles, returns the signed consent to lenders and logs every lender decision.
- `GET /members/:address/access-log`, readable only by that member.
- `/health` now reports `indexed_to_ledger` and answers `503 UPSTREAM_UNAVAILABLE` when PostgreSQL is down.
- CI and the container check run against PostgreSQL 17; the runtime image includes the migrations.

### Added (M0 bootstrap)

- `docs/API.md` specifying the service's guarantees, configuration, SEP-10 sign-in, SEP-53 consents, member data routes, the indexer and tables, each marked with its milestone.
- TypeScript project on Node 22 with strict compiler settings, typed ESLint, vitest and exact dependency pins.
- Validated configuration loading that lists every invalid variable at once.
- `GET /health`, the `{ error: { code, message } }` format for unknown routes, validation and internal errors, and graceful shutdown.
- Container image running as a non-root user, and a compose file with PostgreSQL.
- CI: lint, typecheck, tests, build, a container start-up check, `npm audit` and a gitleaks history scan, with actions pinned to commit SHAs.
- Apache-2.0 licence and Contributor Covenant code of conduct.
