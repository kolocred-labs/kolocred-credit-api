# Architecture: kolocred-credit-api

How this repo fits into KoloCred and how it is built inside. Update it in the same pull request as any change that adds a component, a dependency between repos, or a trust boundary.

## The project as a whole

```mermaid
flowchart LR
  Members[Member wallets] -->|join / contribute| Circle
  Organizer -->|create / start| Factory
  Factory -->|deploys| Circle
  Circle -->|record| Ledger[record contract]
  CreditAPI[credit-api] -->|reads events + records| Ledger
  Lender -->|consented query| CreditAPI
  App[kolocred-app] --> Factory
  App --> Circle
```

| Repo | What it is |
| --- | --- |
| [`kolocred-contracts`](https://github.com/kolocred-labs/kolocred-contracts) | Soroban smart contracts (Rust) |
| [`kolocred-app`](https://github.com/kolocred-labs/kolocred-app) | Mobile app (React Native, Expo) |
| [`kolocred-credit-api`](https://github.com/kolocred-labs/kolocred-credit-api) | TypeScript service (Fastify, PostgreSQL) |

This repo: **kolocred-credit-api** (TypeScript service (Fastify, PostgreSQL)).

## Inside this repo

| Component | Path | Responsibility | M |
| --- | --- | --- | --- |
| Configuration | `src/config.ts` | Read and validate environment variables once; refuse to start on any invalid value | M0 |
| HTTP server | `src/server.ts` | Fastify app, routes with declared schemas, the `{ error: { code, message } }` format | M0 |
| Entry point | `src/index.ts` | Start the server, shut down on SIGINT/SIGTERM | M0 |
| Auth | `src/auth/` | SEP-10 challenge and verification, session tokens, lender check | M2 |
| Consents | `src/consents/` | SEP-53 consent message, signature check, grant, list, revoke | M2 |
| Member data | `src/members/` | Summary from the contract, history from the index, access log | M2 |
| Indexer | `src/indexer/` | Poll `record` events into PostgreSQL, idempotent, with a cursor | M2 |
| Database | `migrations/`, `src/db/` | PostgreSQL tables from `docs/API.md` | M2 |

## Data flow

A lender reads a member's record (M2):

1. The member signs in to the app with SEP-10 and signs a consent message naming the lender and an expiry; the app sends it to `POST /consents`, which checks the signature and stores it.
2. The lender signs in with SEP-10 and calls `GET /members/:address/summary`.
3. Auth checks the token and that the caller is a registered lender; Consents looks up an active consent from the member to this lender.
4. Without one, the request is refused with `NO_CONSENT` and logged. With one, Member data simulates `record.summary(member)` on the chain and reads the history from the index.
5. The access is logged, and the response carries the summary, the history with ledger and transaction of each entry, and the member's signed consent.

## Trust boundaries

| Boundary | What crosses it | How it is checked |
| --- | --- | --- |
| Member or lender to the API | SEP-10 signed challenge, then a session token | challenge signed by the account; token signature and expiry; lender status and consent re-read from the database on every request |
| Member to the API | signed consent | SEP-53 signature by the member over the exact message; expiry within `CONSENT_MAX_DAYS`; lender registered |
| Stellar RPC to the API | `summary` simulation and `record` events | only events of `RECORD_CONTRACT_ID`; the summary comes from the contract, never from the database |
| Operator to the service | environment variables, the SEP-10 signing key, `JWT_SECRET` | validated at start; secrets are never logged or returned |

## State

| Where | What is stored | Who can change it |
| --- | --- | --- |
| Environment | network, RPC, contract id, signing key, token secret | the operator |
| PostgreSQL (M2) | lenders, consents, access log, indexed `record` events, indexer cursor | lenders: the operator; consents: the member who signed them; access log: append-only by the service; events: the indexer only |
| Chain | the savings record itself | only circles registered by the factory (see `kolocred-contracts`) |

## External dependencies

| Dependency | Used for | What happens if it is down |
| --- | --- | --- |
| Stellar RPC (testnet) | `summary` simulation, `record` events | summary requests answer `503 UPSTREAM_UNAVAILABLE`; the indexer retries from its cursor |
| PostgreSQL | consents, access log, index | the service reports unhealthy; no data is served without a consent check |

## Deployment

Testnet only until the mainnet milestone. Contract ids are recorded in `deployments/testnet.json` in the contracts repo.
