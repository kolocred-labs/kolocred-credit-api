# kolocred-credit-api specification

The public surface of this repo. Change this file first, in its own commit, then the code, then the tests. Never renumber an error code or change an event's fields after a version is tagged.

Seeded from the KoloCred project plan on 2026-11-28. Milestone M0 expands it with the exact types, storage keys and error codes; later milestones keep it in step with the code.

## Off-chain: `kolocred-credit-api`

- Indexes `record` events into Postgres.
- A member grants a lender access by signing a SEP-10 challenge and a consent message naming the lender and an expiry; the API stores the consent.
- `GET /members/:address/summary` returns the summary only with a valid consent for the calling lender (lender authenticates with SEP-10 too). Every access is logged and visible to the member at `GET /members/:address/access-log`.
