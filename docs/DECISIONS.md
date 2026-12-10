# Decisions

Architecture and product decisions for this repo, newest first. Add an entry whenever a choice is made that the PRD, SPEC or standards do not already settle. Never edit an old entry; if a decision changes, add a new entry that supersedes it.

## 2026-12-10: Host testnet deployments on Render with managed PostgreSQL

- Status: accepted
- Context: the API runs locally with Docker Compose and in CI, but lender demos and the member app need a repeatable, zero-cost public testnet host that builds the existing `Dockerfile` and pairs it with managed PostgreSQL 17.
- Options: Render (Blueprint `render.yaml` with free Docker web service + free managed PostgreSQL 17); Fly.io (requires a credit card on file and self-managed Postgres or paid Managed Postgres); Railway (trial credit expires and requires a paid plan for ongoing hosting).
- Decision: use Render via a secret-free `render.yaml` Blueprint documented in `docs/DEPLOY.md`.
- Reason: Render runs the repo's unmodified `Dockerfile`, provisions managed PostgreSQL 17 on the free tier without upfront spend, supports native `/health` checks, and auto-generates `JWT_SECRET` while keeping `AUTH_SIGNING_SECRET` out of git (`sync: false`).
- Consequences: free web services spin down after 15 minutes of inactivity (pausing background indexing until woken) and free PostgreSQL instances expire after 30 days; upgrading to Starter removes both limits without changing the Blueprint structure.

## 2026-12-08: Public organization branding and education reference

- Status: accepted
- Context: the organization profile and project READMEs need a visible, factual pointer to the owner's Stellar education evidence for the Wave application.
- Decision: embed the shared KoloCred Labs SVG logo and link to the owner's public Stellar Quest education NFT profile, while making no additional credential, endorsement or audit claims.
- Consequences: the Quest page remains the source of truth for its contents; the organization avatar still has to be selected separately in GitHub settings.

## 2026-12-05: The indexer uses the RPC event id suffix as `event_index`

- Status: accepted
- Context: The spec requires idempotent inserts on `(tx_hash, event_index)`, but Stellar RPC event responses expose `transactionIndex` and `operationIndex`, not an event index. The event `id` ends in a stable suffix such as `-0000000001`.
- Options: use the page position (not stable across pages); add a synthetic order derived from the id's ledger part; store the suffix as text.
- Decision: `entries.event_index` and `finishes.event_index` are `TEXT` holding the suffix of the RPC event id, and the unique key is `(tx_hash, event_index)`.
- Reason: the pair is stable across replays and independent of page boundaries, which is what idempotency needs.
- Consequences: the column is text, not an integer, and the meaning is tied to the RPC event id format.

## 2026-12-05: `indexed_to_ledger` is 0 before the first successful poll

- Status: accepted
- Context: `indexer_state.last_ledger` starts empty, but `/health` and the summary response need a number.
- Options: return `null`; return `INDEX_START_LEDGER - 1`; return 0.
- Decision: return 0 until the first page is stored. `/health` answers `503 UPSTREAM_UNAVAILABLE` on any PostgreSQL error rather than a partial body.
- Reason: 0 is an unambiguous "nothing indexed yet" value and keeps the response schema an integer.
- Consequences: a caller can distinguish an empty index from a real ledger, which is always greater than 0.

## 2026-12-05: An unregistered lender on `POST /consents` is `INVALID_PARAMS`

- Status: accepted
- Context: The spec says the route checks lender registration but does not name the error. `FORBIDDEN` is defined for an account calling a lender route, not for a member naming a lender in a body.
- Decision: answer 400 `INVALID_PARAMS` with "lender is not registered".
- Reason: the caller is a valid member; the request body names a lender that cannot receive a consent.
- Consequences: `FORBIDDEN` remains reserved for the caller's own role.

## 2026-12-05: A lender's allowed access is logged before the RPC read

- Status: accepted
- Context: The spec requires every lender call to be logged, allowed or refused, but a summary read can fail at the RPC simulation.
- Decision: write the refused entry after the consent lookup, and the allowed entry before simulating the summary.
- Reason: the log records the decision on the member's consent, which is already known, and still shows the attempt when RPC later fails.
- Consequences: a failed RPC read leaves an `allowed: true` entry even though no summary was returned.

## 2026-12-05: `last_ledger` is the highest stored event ledger, not the RPC head

- Status: accepted
- Context: `getEvents` returns both a page cursor and the current `latestLedger`, which can be far ahead of the page being processed.
- Decision: after a page with events, store the highest event ledger; for an empty page, store `latestLedger` because the empty range was consumed.
- Reason: reporting the RPC head after a partial page would claim events were indexed before they were.
- Consequences: `indexed_to_ledger` can sit slightly behind the chain head while more pages remain.

## 2026-12-04: The service relays the contract's summary and never scores

- Status: accepted
- Context: Other savings-circle projects in the Wave compute a reputation score off chain or let an admin correct it. A lender then has to trust the operator.
- Options: compute a score in the service from indexed events; return the `record` contract's own `summary(member)` and the raw history.
- Decision: the summary route simulates `record.summary(member)` at request time; the index only adds history, each entry with its ledger and transaction hash.
- Reason: the record contract is append-only and written only by factory-registered circles, so its summary is the trustworthy one. Anything computed here could drift or be edited.
- Consequences: one RPC simulation per summary request; if RPC is down the route answers 503 rather than stale data.

## 2026-12-04: Signed, verifiable consents (SEP-10 sign-in, SEP-53 consent)

- Status: accepted
- Context: The plan says a member grants a lender access by signing a consent. A consent stored only as a database row could be fabricated by an operator.
- Options: a consent row created after SEP-10 sign-in; a consent message signed by the member's key and returned to the lender.
- Decision: members and lenders sign in with SEP-10; the member also signs a fixed consent message (SEP-53) naming the network, lender, scope, expiry and a nonce. The signature is stored and returned to the lender with every response.
- Reason: the lender can prove the member agreed, independent of the operator. Wallets such as Freighter support SEP-53 message signing.
- Consequences: the consent message format is part of the public interface (`docs/API.md`) and is versioned (`v1`).

## 2026-12-04: Fastify 5, zod 4, vitest and typed ESLint, as in the other KoloCred services

- Status: accepted
- Context: The standards name Fastify and schema validation; the exact libraries were open.
- Decision: Fastify 5 with JSON-schema routes, zod 4 for configuration, vitest, ESLint with `typescript-eslint` strict type-checked rules and zero warnings, exact version pins.
- Reason: the same stack the owners already run, so fixes and reviewers carry over.
- Consequences: dependency bumps are explicit pull requests.

## 2026-12-04: Renamed to KoloCred, organization kolocred-labs

- Status: accepted (supersedes the 2026-11-28 names entry)
- Context: before creating the organization, the owners checked the Stellar Wave list. `esusuproof` was still free, but savings circles were already well covered in the Wave (about nine approved repos, including Ajosave, OpenAjo, CircleUp, Moistello and EsuStellar).
- Options: keep EsusuProof; pick a fresh name that is free on GitHub and in the Wave.
- Decision: product name KoloCred ("kolo" is the Nigerian piggy bank); GitHub organization `kolocred-labs`, owned by OTimileyin and Pafekzy; repos `kolocred-contracts`, `kolocred-app`, `kolocred-credit-api`.
- Reason: a distinct name for a project whose focus is the credit record, not the circle itself.
- Consequences: every document and link uses the new names.

## 2026-11-28: Project and repo names

- Status: accepted
- Context: The first names proposed were already used on GitHub.
- Options: keep the original names; choose new names that are free.
- Decision: `esusuproof` for the organization and `esusuproof-credit-api` for this repo.
- Reason: on 2026-11-28 no GitHub account, organization or repo used the name, and no Stellar Wave repo did.
- Consequences: re-check right before creating the organization; names can be taken at any time.
