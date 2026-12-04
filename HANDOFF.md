# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-12-04

## Status

Owner accounts: the GitHub organization `kolocred-labs` has two owners, **OTimileyin** and **Pafekzy**. Work done by agents for OTimileyin is committed as `OTimileyin <279148355+OTimileyin@users.noreply.github.com>`; Pafekzy commits his own work under his own account. No AI co-author lines; merges are done locally (`docs/standards/11-wave-launch.md`, Part A).

M0 bootstrap is done: `docs/API.md` is complete, the service starts with validated configuration and answers `GET /health`, the container runs as a non-root user, and CI runs lint, typecheck, tests, build, a container check, `npm audit` and a gitleaks scan.

## Done in the last session

- `docs/API.md`: guarantees (no own score, no consent no data, verifiable consents, access log, nothing personal), configuration, errors, SEP-10 sign-in, the SEP-53 consent message, consent and member routes, indexer and tables.
- Config, health route, error format and shutdown; Docker image and compose with PostgreSQL; CI; licence and code of conduct.
- Decisions: relay the contract's summary, signed consents, the service stack.

## In progress

- Nothing uncommitted.

## Next step

M2 waits for the contracts' M1 (the `record` events and `summary` view on testnet). Then, in this order: migrations and `src/db/`; the indexer; SEP-10 sign-in and tokens; `npm run lender:add`; consents (grant and list); the summary route with the access log; tests for an expired consent, a revoked consent, an unregistered lender and a member reading another member's log.

## Open questions

- Which repos or issues Pafekzy takes on, so two people never change the same files at once (suggested: this repo's M2).
- Where the service is hosted for the Wave demo (a free container host with PostgreSQL), decided at launch.

## Things that will bite you

- Savings circles are already well covered in Drips Wave (Ajosave, OpenAjo, CircleUp, Moistello, EsuStellar and others). KoloCred stands out on the trustworthy record and consented lender access; keep this service's guarantees in `docs/API.md` intact.
- Use npm 10 (`npx npm@10 install`) when changing dependencies, so the lockfile stays version 3 and CI's `npm ci` accepts it.
- Stellar RPC keeps events for about 7 days on testnet; the indexer must not be down longer than that.

## Do not change without asking

- The repo and organization names, the guarantees in `docs/API.md`, and the consent message format once tagged.
