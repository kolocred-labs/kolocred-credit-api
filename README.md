# kolocred-credit-api

Part of **KoloCred**. TypeScript service (Fastify, PostgreSQL).

Rotating savings circles (Ajo, Esusu, chama, tontine) on Soroban: members contribute a fixed USDC amount each round and one member receives the pot each round. Every on-time contribution becomes part of a member's verifiable savings record, which lenders can read (with the member's consent) as evidence of reliability.

## Status

Milestone M0 (bootstrap) not started. See [`HANDOFF.md`](HANDOFF.md) for the current state and the next step.

## Documents

| Document | What it holds |
| --- | --- |
| [`docs/PRD.md`](docs/PRD.md) | What the product must do and for whom |
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | The full project plan: every repo, milestones, starter issues |
| [`docs/API.md`](docs/API.md) | This repo's specification |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How this repo fits into KoloCred |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Dated decisions |
| [`docs/standards/`](docs/standards/) | Engineering standards shared by every KoloCred repo |
| [`AGENTS.md`](AGENTS.md) | Rules for anyone, human or agent, changing this repo |

## Other KoloCred repos

- [`kolocred-contracts`](../kolocred-contracts) (Soroban smart contracts (Rust))
- [`kolocred-app`](../kolocred-app) (Mobile app (React Native, Expo))

## Quick start

Added at milestone M0. It will take a new contributor from `git clone` to a running local setup.
