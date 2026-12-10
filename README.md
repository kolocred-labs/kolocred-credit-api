# kolocred-credit-api

<p align="center">
  <img src="https://raw.githubusercontent.com/kolocred-labs/.github/main/brand/kolocred-labs-logo.svg" alt="KoloCred Labs logo" width="180" />
</p>

The credit API of **KoloCred**: it indexes each member's on-chain savings record and lets a lender read it, only with that member's signed consent.

Members of a KoloCred savings circle (Ajo, Esusu, chama, tontine) build an append-only record of every contribution, on time, late or missed, in the [`record` contract](https://github.com/kolocred-labs/kolocred-contracts). Many of them have no credit file. This service turns that record into evidence a lender can use, while keeping the member in charge of who sees it.

## Owner's Stellar education profile

[Pafekzy's public Stellar Quest education NFT profile](https://quest.stellar.org/profile/1287193992890683463) is included as an external education reference for this Stellar project. Verify any NFT or education details on the linked page; this link does not imply an endorsement, audit, or additional credential.

## What it guarantees

- **No score of its own.** The summary is the `record` contract's own `summary(member)`, read from the chain on each request. The round-by-round history carries the ledger and transaction of every entry, so a lender can check it on chain.
- **No consent, no data.** A lender sees a member's record only while the member's consent for that lender is active. Revoking works on the next request.
- **Verifiable consent.** The member signs each consent with their Stellar key (SEP-53). The lender receives the signature and can prove the member agreed without trusting the operator.
- **Every read is logged for the member.** Allowed and refused requests both appear in the member's access log.
- **Nothing personal stored.** Stellar addresses, consents and access logs only.

The full interface (routes, errors, the consent message, the indexer and tables) is in [`docs/API.md`](docs/API.md).

## Status

| Milestone | State |
| --- | --- |
| M0 bootstrap: spec, config, health route, container, CI | done |
| M1 contracts (in `kolocred-contracts`) | done, on testnet |
| M2 this service: SEP-10 sign-in, consents, summary, access log, indexer | done |
| M3 app, M4 Wave-ready | planned |

Not audited. Testnet only. See [`HANDOFF.md`](HANDOFF.md) for the current state and the next step.

## What works now

- `GET /auth` and `POST /auth`: SEP-10 sign-in, returning an HS256 session token.
- `POST /consents`, `GET /consents` and `GET /lender/consents`: signed SEP-53 consents with expiry, scope, nonce and lender checks.
- `GET /members/:address/summary`: the contract's summary, indexed history and circles, plus the signed consent when a lender calls. Every lender call is logged.
- `GET /members/:address/access-log`: the member's own access log, newest first, 100 per page.
- The indexer polls the live testnet `record` contract and stores its events idempotently.
- `GET /health` reports the last indexed ledger and answers `503` when PostgreSQL is down.
- `npm run lender:add -- <address> <name>` registers a lender.

## Quick start with Docker

Requirements: Docker. Compose starts both the API and PostgreSQL 17.

```bash
git clone https://github.com/kolocred-labs/kolocred-credit-api.git
cd kolocred-credit-api
npx npm@10 ci
cp .env.example .env
```

Generate the two secrets and put them in `.env`, replacing the placeholders:

```bash
node -e "import('@stellar/stellar-sdk').then((s) => console.log(s.Keypair.random().secret()))"  # AUTH_SIGNING_SECRET
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"                   # JWT_SECRET
```

Then:

```bash
docker compose up --build
curl localhost:8080/health
```

`/health` answers with the network and the last ledger the indexer has stored, for example:

```json
{ "status": "ok", "version": "0.1.0", "network": "testnet", "indexed_to_ledger": 6082754 }
```

`/health` returns `503 UPSTREAM_UNAVAILABLE` while PostgreSQL is unreachable.

## Run locally

Requirements: Node.js 22 or later, npm 10 and PostgreSQL 17.

```bash
docker compose up -d db
npx npm@10 ci
cp .env.example .env    # generate the two secrets as above
npm run dev
```

Migrations run automatically at start-up. The indexer starts from `INDEX_START_LEDGER` (the record contract's deployment ledger, or a little before) and follows the RPC cursor.

## Register a lender

With the API's database running, from the repo root:

```bash
npm run lender:add -- GDGKPUX5ABWY7DGIIXCASCJQRTXUNYRDPVHDNOZQZOB2NTJIFQ3U5UX3 "Example Lender"
```

The name is stored only in this database; no other personal data is kept.

## Checks

The same checks run in CI on every pull request, with a PostgreSQL service:

```bash
npx npm@10 ci
docker compose up -d db
npm run lint
npm run typecheck
npm test
npm run build
```

The tests use `DATABASE_URL` and default to
`postgres://kolocred:kolocred@localhost:5432/kolocred_test`. Create that database
once:

```bash
docker compose exec db createdb -U kolocred kolocred_test
```

Indexer tests use fake RPC pages built with the Stellar SDK; they do not touch testnet.

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`AGENTS.md`](AGENTS.md). Change `docs/API.md` first, in its own commit, then the code and tests. Report security problems privately through the Security tab ([`SECURITY.md`](SECURITY.md)); known attacks and open problems are in the [threat model](https://github.com/kolocred-labs/kolocred-contracts/blob/main/docs/THREAT_MODEL.md).

## Documents

| Document | What it holds |
| --- | --- |
| [`docs/API.md`](docs/API.md) | This service's specification |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Components, trust boundaries and state |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Hosting a public testnet instance on Render with managed PostgreSQL |
| [`docs/PRD.md`](docs/PRD.md) | What the product must do and for whom |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | Every repo, milestones and starter issues |
| [`docs/standards/`](docs/standards/) | Engineering standards shared by every KoloCred repo |

## Other KoloCred repos

- [`kolocred-contracts`](https://github.com/kolocred-labs/kolocred-contracts): Soroban contracts for circles and the savings record (Rust)
- [`kolocred-app`](https://github.com/kolocred-labs/kolocred-app): mobile app for members and organizers (React Native, Expo)

## Licence

[Apache-2.0](LICENSE).
