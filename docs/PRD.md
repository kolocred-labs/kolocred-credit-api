# KoloCred: product requirements

Copied from the KoloCred project plan on 2026-11-28. When this file and the code disagree about what the product should do, this file wins and the code is the bug; when this file is wrong, change it in its own pull request first.

## Summary

Rotating savings circles (Ajo, Esusu, chama, tontine) on Soroban: members contribute a fixed USDC amount each round and one member receives the pot each round. Every on-time contribution becomes part of a member's verifiable savings record, which lenders can read (with the member's consent) as evidence of reliability.

## Users and the problem

- **Member:** already saves in informal circles but has no record lenders accept, and depends on trusting the organizer with cash.
- **Organizer:** runs the circle; wants members to pay on time without chasing them.
- **Lender:** wants evidence of repayment behaviour for people without a credit file.

## Scope

In v1: circles with fixed contribution, fixed member order, round length in days; collateral deposit equal to one contribution; late and missed payment rules; a signed savings record per member; a read API for lenders with member consent.

Not in v1: random or auction-based payout order, loans issued by the app itself, fiat ramps inside the app (link to an anchor).

## Milestones

| | Deliverable | Acceptance criteria |
| --- | --- | --- |
| M0 | Bootstrap | Three repos per `docs/04-repo-bootstrap.md`; CI green; SPEC.md complete. |
| M1 | Contracts | All three contracts with tests covering: a full 5-member rotation, a late payment, a missed payment paid from collateral, a default; balances conserved; testnet deploy script; scripted testnet run of a full rotation. |
| M2 | Credit API | Indexer and consented summary route; tests for consent expiry and an unauthorized lender; access log. |
| M3 | App | Create, join, contribute and view record on a phone against testnet; consent screen. |
| M4 | Wave-ready | 20+ issues; THREAT_MODEL.md (organizer collusion, collateral sizing, privacy of records). |

## Risks and open questions

- Savings records are personal financial data. Only aggregated counts leave the API, only with consent, and nothing personal is stored on chain.
- Circles already exist on Wave (for example `ajosave`); the credit record and lender consent are what make this one different. Keep that the focus.

## Repos

| Repo | What it is |
| --- | --- |
| [`kolocred-contracts`](https://github.com/kolocred-labs/kolocred-contracts) | Soroban smart contracts (Rust) |
| [`kolocred-app`](https://github.com/kolocred-labs/kolocred-app) | Mobile app (React Native, Expo) |
| [`kolocred-credit-api`](https://github.com/kolocred-labs/kolocred-credit-api) | TypeScript service (Fastify, PostgreSQL) |
