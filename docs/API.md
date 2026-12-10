# kolocred-credit-api specification

The public surface of this repo. Change this file first, in its own commit, then the code, then the tests. Never renumber an error code or change a route's response fields after a version is tagged; add instead.

The **M** column says which milestone implements each part. "Issue" marks parts left for contributors as Wave issues.

## What this service guarantees

The service stands between a member's on-chain savings record and the lenders who want to read it. It is built so that a lender can trust what it returns and a member stays in control:

1. **The service never computes a score.** The summary it returns is the `record` contract's own `summary(member)` view, read from the chain at request time. The index in PostgreSQL only adds the round-by-round history, and every history entry carries the ledger and transaction it came from, so a lender can check it on chain.
2. **No consent, no data.** A lender sees a member's record only while that member's consent for that lender is active: signed by the member, not expired and not revoked. Revoking takes effect on the next request.
3. **Consents are verifiable.** A consent is a message the member signs with their Stellar key ([SEP-53](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md)). The service stores the signature and returns it to the lender, so the lender can prove the member agreed without trusting the operator.
4. **Every read is visible to the member.** Each request a lender makes for a member's data, allowed or refused, is written to an access log the member can read.
5. **Nothing personal is stored.** Only Stellar addresses, consents, access logs and what the chain already holds. No names, phone numbers or documents.

## Versions

| Item | Version |
| --- | --- |
| Node.js | 22 or later (`engines` in `package.json`; the container uses `node:22-alpine`) |
| npm | 10 (lockfile version 3) |
| Fastify | 5 |
| PostgreSQL | 17 (from M2) |
| Language | TypeScript, `strict`, ES modules |

## Configuration

Read once from the environment at start-up (`src/config.ts`) and validated; the service exits listing every invalid variable at once. `.env.example` lists them all.

| Variable | Required | Default | Meaning | M |
| --- | --- | --- | --- | --- |
| `STELLAR_NETWORK` | yes | | `testnet` or `mainnet` | M0 |
| `STELLAR_RPC_URL` | yes | | Stellar RPC endpoint, `https` only | M0 |
| `STELLAR_NETWORK_PASSPHRASE` | yes | | Network passphrase | M0 |
| `PORT` | no | `8080` | HTTP port | M0 |
| `LOG_LEVEL` | no | `info` | `fatal`, `error`, `warn`, `info`, `debug` or `trace` | M0 |
| `DATABASE_URL` | yes | | PostgreSQL connection string | M2 |
| `RECORD_CONTRACT_ID` | yes | | `record` contract id, from `deployments/testnet.json` in `kolocred-contracts` | M2 |
| `INDEX_START_LEDGER` | yes | | Ledger to start indexing from on an empty database (the record's deployment ledger) | M2 |
| `AUTH_SIGNING_SECRET` | yes | | Secret key of the service's SEP-10 signing account. Testnet only; never commit a real value | M2 |
| `AUTH_HOME_DOMAIN` | yes | | Home domain put in SEP-10 challenges, for example `api.kolocred.test` | M2 |
| `JWT_SECRET` | yes | | At least 32 characters; signs session tokens | M2 |
| `TOKEN_TTL_SECS` | no | `3600` | Lifetime of a session token | M2 |
| `CONSENT_MAX_DAYS` | no | `365` | Longest expiry a member may grant | M2 |
| `INDEX_POLL_SECS` | no | `10` | Seconds between indexer polls | M2 |
| `RATE_LIMIT_PER_MINUTE` | no | `60` | Requests per minute per lender | Issue |
| `METRICS_TOKEN` | no | | Bearer token protecting `GET /metrics`; when unset, the route is disabled | M2 |

## Errors

Every error response has the same body:

```json
{ "error": { "code": "NO_CONSENT", "message": "No active consent from this member for this lender" } }
```

| Code | HTTP | When |
| --- | --- | --- |
| `INVALID_PARAMS` | 400 | Body, path or query fails validation (bad address, expiry in the past or too far, malformed transaction) |
| `UNAUTHORIZED` | 401 | Missing, invalid or expired session token; a SEP-10 challenge that does not verify |
| `FORBIDDEN` | 403 | The token's account may not use this route (not a registered lender, or a member reading another member's data) |
| `NO_CONSENT` | 403 | A lender asks for a member's data without an active consent |
| `NOT_FOUND` | 404 | Unknown route or consent id |
| `CONFLICT` | 409 | The consent is already revoked; a consent with this nonce already exists |
| `RATE_LIMITED` | 429 | Too many requests |
| `UPSTREAM_UNAVAILABLE` | 503 | Stellar RPC or PostgreSQL did not answer |
| `INTERNAL` | 500 | Anything else; details go to the log only, never to the client |

## Authentication

Members and lenders sign in the same way, with [SEP-10](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0010.md) web authentication, and receive a session token for `Authorization: Bearer <token>`.

| Route | Auth | Body or query | Response | M |
| --- | --- | --- | --- | --- |
| `GET /auth?account=G...` | none | `account`: the Stellar account signing in | `200 { transaction, network_passphrase }`: a challenge transaction signed by the service, valid for 5 minutes | M2 |
| `POST /auth` | none | `{ transaction }`: the challenge, also signed by `account` | `200 { token, expires_at }` | M2 |

The token is a JWT (HS256, `JWT_SECRET`) with `sub` = the account and `exp`. A token says who the caller is, not what they may read: whether the account is a lender, and which consents it holds, is checked against the database on every request, so a revoked consent or a removed lender stops working at once.

**Lenders** are accounts the operator registered in the `lenders` table with `npm run lender:add -- <address> <name>` (M2). Any other account is treated as a member.

## Consents

A member grants one lender read access until an expiry. The member signs this exact message (UTF-8, one field per line, no trailing newline) with SEP-53:

```text
KoloCred consent v1
network: <STELLAR_NETWORK_PASSPHRASE>
member: <member address>
lender: <lender address>
scope: summary
expires_at: <RFC 3339 time, UTC, seconds precision>
nonce: <32 hex characters chosen by the app>
```

| Route | Auth | Body | Response | M |
| --- | --- | --- | --- | --- |
| `POST /consents` | member | `{ lender, expires_at, nonce, signature }`; `signature` is the base64 SEP-53 signature of the message above | `201` the consent | M2 |
| `GET /consents` | member | | `200 { consents: [...] }`, the member's own, newest first | M2 |
| `DELETE /consents/:id` | member who granted it | | `200` the consent with `revoked_at` set | Issue |
| `GET /lender/consents` | lender | | `200 { consents: [...] }`, active consents granted to this lender | M2 |

`POST /consents` checks that the lender is registered, that `expires_at` is in the future and at most `CONSENT_MAX_DAYS` away, and that the signature verifies for the token's account over the message rebuilt from these fields. The service never signs a consent itself.

A consent in responses:

```json
{
  "id": "0b8f0c9e-5d3c-4c5e-9a43-3f1f3c2a9a10",
  "member": "G...",
  "lender": "G...",
  "scope": "summary",
  "expires_at": "2027-06-01T00:00:00Z",
  "nonce": "4f7c2a9d8e1b3c5a6f0e9d8c7b6a5f4e",
  "message": "KoloCred consent v1\nnetwork: ...",
  "signature": "base64...",
  "created_at": "2026-12-10T09:30:00Z",
  "revoked_at": null
}
```

A consent is **active** when `revoked_at` is null and `expires_at` is later than now.

## Member data

| Route | Auth | Response | M |
| --- | --- | --- | --- |
| `GET /members/:address/summary` | lender with an active consent from `:address`, or the member themself | `200` the record below | M2 |
| `GET /members/:address/access-log` | the member themself | `200 { entries: [...] }`, newest first, at most 100 per page, `?before=<id>` for the next page | M2 |

`GET /members/:address/summary` response:

```json
{
  "member": "G...",
  "summary": {
    "on_time": 14,
    "late": 1,
    "missed": 0,
    "saved": "1500000000",
    "circles_completed": 3,
    "circles_defaulted": 0
  },
  "read_at_ledger": 1234567,
  "record_contract": "C...",
  "history": [
    {
      "circle": "C...",
      "round": 4,
      "outcome": "on_time",
      "amount": "100000000",
      "ledger": 1230001,
      "tx_hash": "a1b2..."
    }
  ],
  "circles": [
    { "circle": "C...", "finished": true, "defaulted": false, "ledger": 1231000, "tx_hash": "c3d4..." }
  ],
  "indexed_to_ledger": 1234560,
  "consent": { "id": "...", "message": "...", "signature": "..." }
}
```

- `summary` is the result of simulating `record.summary(member)` at `read_at_ledger`. Amounts are strings in the asset's smallest unit (7 decimals: `"100000000"` is 10 USDC), because they can exceed JavaScript's safe integers.
- `history` and `circles` come from the index, newest first, up to `indexed_to_ledger`. `outcome` is `on_time`, `late` or `missed`.
- `consent` is present when a lender calls, so the lender keeps proof of the member's agreement.

Every call to this route by a lender, allowed or not, adds an access-log entry. An access-log entry:

```json
{ "id": 42, "lender": "G...", "route": "summary", "allowed": true, "reason": null, "at": "2026-12-10T09:31:02Z" }
```

`reason` is `NO_CONSENT` when refused.

## Health

| Route | Auth | Response | M |
| --- | --- | --- | --- |
| `GET /health` | none | `200 { status: "ok", version, network }` | M0 |

From M2 the response adds `indexed_to_ledger`, and the route answers `503 UPSTREAM_UNAVAILABLE` if PostgreSQL is down.

## Metrics

| Route | Auth | Response | M |
| --- | --- | --- | --- |
| `GET /metrics` | `Authorization: Bearer <METRICS_TOKEN>` | `200` Prometheus text exposition format (`text/plain; version=0.0.4`) | M2 |

When `METRICS_TOKEN` is unset, `GET /metrics` is not registered and returns `404 NOT_FOUND`. When set, missing or invalid bearer tokens return `401 UNAUTHORIZED`.

| Metric | Type | Description |
| --- | --- | --- |
| `kolocred_indexer_rpc_latest_ledger` | gauge | Latest ledger reported by Stellar RPC on the most recent indexer poll |
| `kolocred_indexer_indexed_to_ledger` | gauge | Highest ledger persisted by the indexer (`indexer_state.last_ledger`) |
| `kolocred_indexer_lag_ledgers` | gauge | Difference `max(0, rpc_latest_ledger - indexed_to_ledger)` |
| `kolocred_indexer_errors_total` | counter | Total indexer poll failures |
| `kolocred_http_requests_total{method,route,status}` | counter | Total HTTP responses grouped by method, Fastify route template, and status code |

**Suggested alerts**:
- **Indexer lag > 1 hour**: `kolocred_indexer_lag_ledgers > 720` for 15 minutes (at ~5 seconds per Stellar ledger, 720 ledgers ≈ 1 hour; Stellar RPC retains events for ~7 days).
- **Sustained indexer errors**: `increase(kolocred_indexer_errors_total[15m]) > 10`.

## Indexer

A loop in the same process (M2) that keeps PostgreSQL in step with the `record` contract:

1. Read the cursor from `indexer_state`; on an empty database start at `INDEX_START_LEDGER`.
2. Call RPC `getEvents` for `RECORD_CONTRACT_ID` with the topics below, from the cursor, up to 1000 events.
3. In one database transaction, insert the events and move the cursor. Inserts are idempotent on `(tx_hash, event_index)`, so a crash between steps never duplicates or loses an event.
4. Sleep `INDEX_POLL_SECS` when caught up.

| `record` event | Stored in |
| --- | --- |
| `circle_registered {circle}` | `circles` |
| `logged {member, circle} round, outcome, amount` | `entries` |
| `finished {member, circle} defaulted` | `finishes` |

Stellar RPC keeps events for a limited window (about 7 days on testnet), so the indexer must not stay down longer than that. If the cursor falls outside the window, the indexer stops with an error naming the gap instead of skipping it; the operator re-indexes from an archive RPC.

## Tables

Created by numbered SQL files in `migrations/`, applied in order at start-up (M2).

| Table | Columns | Notes |
| --- | --- | --- |
| `lenders` | `address` PK, `name`, `added_at` | Managed by the operator |
| `consents` | `id` UUID PK, `member`, `lender` FK, `scope`, `expires_at`, `nonce`, `message`, `signature`, `created_at`, `revoked_at` | Unique `(member, nonce)`; index on `(lender, member)` |
| `access_log` | `id` bigserial PK, `member`, `lender`, `route`, `allowed`, `reason`, `at` | Append-only; index on `(member, id desc)` |
| `circles` | `circle` PK, `ledger`, `tx_hash` | From `circle_registered` |
| `entries` | `circle`, `member`, `round`, `outcome`, `amount` numeric, `ledger`, `tx_hash`, `event_index` | Unique `(circle, member, round)` and `(tx_hash, event_index)` |
| `finishes` | `circle`, `member`, `defaulted`, `ledger`, `tx_hash`, `event_index` | Unique `(circle, member)` |
| `indexer_state` | `id` = 1, `cursor`, `last_ledger`, `updated_at` | One row |

No column holds a name, phone number or any data that is not already public on chain, except the lender's display name.

## Contract calls

| Call | How | When |
| --- | --- | --- |
| `record.summary(member) -> Summary` | `simulateTransaction`, no fee, no signature | each summary request |
| `getEvents` on `record` | RPC | indexer loop |

The service never submits a transaction and holds no key that can move funds. `AUTH_SIGNING_SECRET` only signs SEP-10 challenges; its account needs no balance.
