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

Filled in at M0 from `docs/API.md`: one row per module or contract, with its path and responsibility.

| Component | Path | Responsibility |
| --- | --- | --- |

## Data flow

Filled in at M1: step by step for the main flow, naming which component does each step.

## Trust boundaries

| Boundary | What crosses it | How it is checked |
| --- | --- | --- |
| User wallet to contract | signed invocation | `require_auth` on the acting address |

## State

| Where | What is stored | Who can change it |
| --- | --- | --- |

## External dependencies

| Dependency | Used for | What happens if it is down |
| --- | --- | --- |
| Stellar RPC (testnet) | reads, simulation, submission | to be filled in at M1 |

## Deployment

Testnet only until the mainnet milestone. Contract ids are recorded in `deployments/testnet.json` in the contracts repo.
