# kolocred-credit-api

The credit API of **KoloCred**: it indexes each member's on-chain savings record and lets a lender read it, only with that member's signed consent.

Members of a KoloCred savings circle (Ajo, Esusu, chama, tontine) build an append-only record of every contribution, on time, late or missed, in the [`record` contract](https://github.com/kolocred-labs/kolocred-contracts). Many of them have no credit file. This service turns that record into evidence a lender can use, while keeping the member in charge of who sees it.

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
| M1 contracts (in `kolocred-contracts`) | next |
| M2 this service: SEP-10 sign-in, consents, summary, access log, indexer | planned |
| M3 app, M4 Wave-ready | planned |

Not audited. Testnet only. See [`HANDOFF.md`](HANDOFF.md) for the current state and the next step.

## Quick start

Requirements: Node.js 22 or later and npm 10. Docker is optional.

```bash
git clone https://github.com/kolocred-labs/kolocred-credit-api.git
cd kolocred-credit-api
npm ci
cp .env.example .env      # the testnet defaults work as they are for M0
npm run dev               # http://localhost:8080/health
```

With Docker (also starts the PostgreSQL that M2 uses):

```bash
cp .env.example .env
docker compose up --build
curl localhost:8080/health
```

`/health` answers `{"status":"ok","version":"0.1.0","network":"testnet"}`.

## Checks

The same checks run in CI on every pull request:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`AGENTS.md`](AGENTS.md). Change `docs/API.md` first, in its own commit, then the code and tests. Report security problems privately through the Security tab ([`SECURITY.md`](SECURITY.md)).

## Documents

| Document | What it holds |
| --- | --- |
| [`docs/API.md`](docs/API.md) | This service's specification |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Components, trust boundaries and state |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions |
| [`docs/PRD.md`](docs/PRD.md) | What the product must do and for whom |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | Every repo, milestones and starter issues |
| [`docs/standards/`](docs/standards/) | Engineering standards shared by every KoloCred repo |

## Other KoloCred repos

- [`kolocred-contracts`](https://github.com/kolocred-labs/kolocred-contracts): Soroban contracts for circles and the savings record (Rust)
- [`kolocred-app`](https://github.com/kolocred-labs/kolocred-app): mobile app for members and organizers (React Native, Expo)

## Licence

[Apache-2.0](LICENSE).
