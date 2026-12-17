# Handoff

The state of this repo for whoever works on it next, human or agent. Rewrite this file at the end of every working session; do not append a diary. Keep it under one screen.

Last updated: 2026-12-08

## Status

Owner accounts: the GitHub organization `kolocred-labs` has two owners, **OTimileyin** and **Pafekzy**. Work done by agents for OTimileyin is committed as `OTimileyin <279148355+OTimileyin@users.noreply.github.com>`; Pafekzy commits his own work under his own account. No AI co-author lines; merges are done locally (`docs/standards/11-wave-launch.md`, Part A).

M0 and M2 are done and merged to `main` (pull request #1, 2026-12-05). The contracts' M1 is live on testnet and the member app's M3 is live at https://kolocred-app.vercel.app. Launch: 11 Wave issues are open here (#2-#12); the threat model is in `kolocred-contracts/docs/THREAT_MODEL.md`; the application answers are in `wave-orgs/kolocred/drips-application-answers.txt`.

## Done in the last session

- Config: `DATABASE_URL`, `RECORD_CONTRACT_ID`, `INDEX_START_LEDGER`, `AUTH_SIGNING_SECRET`, `AUTH_HOME_DOMAIN`, `JWT_SECRET` and the three numeric settings, all validated at start-up.
- PostgreSQL: seven numbered migrations, an advisory-locked runner, typed queries, and a PostgreSQL service in CI.
- SEP-10 sign-in and HS256 tokens; lender status re-read from the database on every request.
- Consents: SEP-53 message and signature check, expiry and nonce rules, member and lender listing. Deletion and rate limiting are left as Wave issues.
- Indexer: `circle_registered`, `logged` and `finished` decoded from fake RPC pages in tests; idempotent on `(tx_hash, event_index)`; cursor stored with each page.
- Member data: summary simulated from `record.summary(member)`, history and circles from the index, consent attached for lenders, every lender decision logged; member-only access log.
- `/health` reports `indexed_to_ledger` and answers `503` when PostgreSQL is down.
- Docker image carries the migrations; compose starts PostgreSQL; README, architecture, changelog and decisions updated.
- Local checks: lint, typecheck, 57 tests and build pass. `docker compose up --build` answered `{"status":"ok",...,"indexed_to_ledger":6082750}` and the indexer stored the live testnet events (3 circles, 28 entries, 5 finishes).
- README now carries the organization logo and a factual link to the owner's public Stellar Quest education NFT profile.

## In progress

- Nothing uncommitted.

## Next step

Repo upkeep, spread out so the history grows steadily: security checks (Dependabot, dependency review, ClamAV scan) were added on 2026-12-17. Week of 2026-12-21: add a release workflow and tag `v0.1.0` (branch `chore/release-workflow`). Week of 2026-12-28: add `roadmap.md` (branch `docs/roadmap`). The release branch is prepared locally; before tagging, rename `## [Unreleased]` in CHANGELOG.md to `## [0.1.0] - <date>`, because the release workflow takes its notes from that section. The roadmap is written that week from the open issues.

1. Host the service for testnet (issue #10) with CORS for the app's web origin (issue #4), so the app's Lender access works on the web.
2. Review contributors' pull requests for the Wave issues; merge locally with `--no-ff`.

## Open questions

- Which repos or issues Pafekzy takes on, so two people never change the same files at once.
- Where the service is hosted for the Wave demo (a free container host with PostgreSQL), decided at launch.
- History is unbounded until issue #5 lands.

## Things that will bite you

- Use npm 10 (`npx npm@10 install`) when changing dependencies, so the lockfile stays version 3 and CI's `npm ci` accepts it.
- Stellar RPC keeps events for about 7 days on testnet; the indexer must not be down longer than that, and it stops rather than skipping a gap.
- `event_index` is the suffix of the RPC event id, not the page position (see `docs/DECISIONS.md`).
- Tests need PostgreSQL: `docker compose up -d db` and a `kolocred_test` database.
- `.env` is ignored; generate `AUTH_SIGNING_SECRET` and `JWT_SECRET` rather than reusing any value from a session.

## Do not change without asking

- The repo and organization names, the guarantees in `docs/API.md`, and the consent message format once tagged.
