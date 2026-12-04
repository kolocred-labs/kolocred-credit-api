# 02. Savings circles that build credit

Working name: **KoloCred**. Repos: `kolocred-contracts`, `kolocred-app`, `kolocred-credit-api`.

## Summary

Rotating savings circles (Ajo, Esusu, chama, tontine) on Soroban: members contribute a fixed USDC amount each round and one member receives the pot each round. Every on-time contribution becomes part of a member's verifiable savings record, which lenders can read (with the member's consent) as evidence of reliability.

## Users and the problem

- **Member:** already saves in informal circles but has no record lenders accept, and depends on trusting the organizer with cash.
- **Organizer:** runs the circle; wants members to pay on time without chasing them.
- **Lender:** wants evidence of repayment behaviour for people without a credit file.

## Scope

In v1: circles with fixed contribution, fixed member order, round length in days; collateral deposit equal to one contribution; late and missed payment rules; a signed savings record per member; a read API for lenders with member consent.

Not in v1: random or auction-based payout order, loans issued by the app itself, fiat ramps inside the app (link to an anchor).

## Architecture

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

## Contracts (`kolocred-contracts`)

### `factory`

| Function | Auth | Errors | Event |
| --- | --- | --- | --- |
| `create_circle(organizer, asset, contribution, members: Vec<Address>, round_secs: u64, grace_secs: u64) -> Address` | organizer | `TooFewMembers`, `TooManyMembers`, `InvalidAmount`, `DuplicateMember` | `circle_created {circle, organizer} members, contribution` |

Members: 3 to 20 (`MAX_MEMBERS = 20`). Deploys a `circle` instance from an installed wasm hash.

### `circle`

| Function | Auth | Errors | Event |
| --- | --- | --- | --- |
| `join(member)` | member | `NotInvited`, `AlreadyJoined`, `AlreadyStarted` | `joined {member}` (collateral transferred in) |
| `start()` | organizer | `NotAllJoined`, `AlreadyStarted` | `started round_secs` |
| `contribute(member)` | member | `NotMember`, `NotStarted`, `AlreadyPaidThisRound`, `CircleFinished` | `contributed {member, round} on_time: bool` |
| `close_round()` | anyone | `RoundNotOver`, `CircleFinished` | `payout {recipient, round} amount`, `missed {member, round}` for each non-payer |
| `withdraw_collateral(member)` | member | `CircleNotFinished`, `NothingToWithdraw` | `collateral_returned {member} amount` |
| `state()`, `round()`, `paid(member, round)` | view | | |

Rules: a round ends at `start + round * round_secs + grace_secs`. A contribution after `start + round * round_secs` but within grace is late (`on_time: false`). At `close_round`, each member who did not pay has the contribution taken from their collateral; a member whose collateral is used up is marked `defaulted` and their later payouts are reduced by what they owe. The pot goes to the member whose turn it is.

### `record`

| Function | Auth | Errors | Event |
| --- | --- | --- | --- |
| `log(circle, member, round, outcome: Outcome)` | registered circle | `NotCircle` | `logged {member} circle, round, outcome` |
| `summary(member) -> Summary` | view | | |

`Outcome` is `OnTime`, `Late` or `Missed`. `Summary` holds counts per outcome and circles completed. Only circles deployed by the factory may log.

## Off-chain: `kolocred-credit-api`

- Indexes `record` events into Postgres.
- A member grants a lender access by signing a SEP-10 challenge and a consent message naming the lender and an expiry; the API stores the consent.
- `GET /members/:address/summary` returns the summary only with a valid consent for the calling lender (lender authenticates with SEP-10 too). Every access is logged and visible to the member at `GET /members/:address/access-log`.

## App: `kolocred-app` (React Native + Expo)

Screens: my circles; create circle (invite by address or share link); circle detail with round timeline, who has paid, next payout; contribute; my savings record; consents (grant, list, revoke).

## Milestones

| | Deliverable | Acceptance criteria |
| --- | --- | --- |
| M0 | Bootstrap | Three repos per `docs/04-repo-bootstrap.md`; CI green; SPEC.md complete. |
| M1 | Contracts | All three contracts with tests covering: a full 5-member rotation, a late payment, a missed payment paid from collateral, a default; balances conserved; testnet deploy script; scripted testnet run of a full rotation. |
| M2 | Credit API | Indexer and consented summary route; tests for consent expiry and an unauthorized lender; access log. |
| M3 | App | Create, join, contribute and view record on a phone against testnet; consent screen. |
| M4 | Wave-ready | 20+ issues; THREAT_MODEL.md (organizer collusion, collateral sizing, privacy of records). |

## Starter issues (after M1)

1. `circle`: view `next_payout() -> (recipient, timestamp)` (100).
2. `circle`: organizer can cancel before `start`, returning all collateral (150).
3. `factory`: list circles of a member with a bounded index (150).
4. `record`: `on_time_ratio_bps(member)` view (100).
5. Credit API: rate limit per lender (150).
6. Credit API: revoke consent route with immediate effect (150).
7. App: push reminder one day before a round ends (200).
8. App: Yoruba, Hausa and Igbo translations (150).
9. Docs: how collateral protects members, in plain language (100).

## Risks and open questions

- Savings records are personal financial data. Only aggregated counts leave the API, only with consent, and nothing personal is stored on chain.
- Circles already exist on Wave (for example `ajosave`); the credit record and lender consent are what make this one different. Keep that the focus.
