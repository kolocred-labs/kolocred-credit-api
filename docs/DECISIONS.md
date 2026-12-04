# Decisions

Architecture and product decisions for this repo, newest first. Add an entry whenever a choice is made that the PRD, SPEC or standards do not already settle. Never edit an old entry; if a decision changes, add a new entry that supersedes it.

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
