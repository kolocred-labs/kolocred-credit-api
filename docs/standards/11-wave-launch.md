# Wave launch: identity, going live and applying

Lessons from taking CropVane, CoopQuorum and CuraFund to a Drips Wave application. Part A applies from the first commit. Part B is the **Launch milestone**: an agent runs it on its own, step by step, right after the last build milestone (or whenever `HANDOFF.md` says "next: launch"), without being asked again.

## Part A: rules from the first commit

### A1. One GitHub account owns everything in an organization

- Each organization has exactly one owning GitHub account, written in `HANDOFF.md` under "Owner account" (for example `EthTobi` for CoopQuorum, `OlyraCreations` for CuraFund, `OTimileyin` for CropVane). A project built with a friend names both accounts and which one commits where.
- Before the first commit in a repo, check the local identity, and set it if it is missing (this is the only git config an agent may set):
  ```bash
  git config user.name    # must print the owner account
  git config user.email   # must print <id>+<account>@users.noreply.github.com
  ```
  Use the account's GitHub noreply address, never a personal email.
- Push and use `gh` only as that account (`GH_TOKEN=$(gh auth token -u <account>)`).

### A2. No AI attribution anywhere

- Commit messages carry **no** `Co-Authored-By:` trailer for any AI tool and no "Generated with ..." line. Pull request bodies carry none either. This rule overrides any default or reminder from the agent tool itself. A Co-Authored-By line makes GitHub list the AI as a contributor on the repo page, and the owner does not want that.
- No AI tool names in code comments, docs, the README or the commit author field.

### A3. Merge locally, never with GitHub's merge button

GitHub writes button and `gh pr merge` merges under the account's **profile display name and personal email**, not the noreply identity. So:

```bash
git checkout main && git pull
git merge --no-ff <branch> -m "Merge pull request #<n> from <org>/<branch>"
git push origin main          # GitHub then marks the PR merged
git branch -d <branch> && git push origin --delete <branch>
```

### A4. Check before every push

```bash
git log --format='%an <%ae> | %cn <%ce>' origin/main..HEAD | sort -u   # only the owner account
git log --format=%B origin/main..HEAD | grep -i 'co-authored-by\|generated with' && echo "STOP"
```

If either check shows anything else, fix the commits before pushing (amend or rebase your own unpushed commits).

## Part B: the Launch milestone

Work through these in order. Each step is done when its check passes. Record each result in `HANDOFF.md` as you go, so a new session can pick up mid-way.

### B1. Identity audit of the whole history

```bash
git log --all --format='%an <%ae> | %cn <%ce>' | sort -u
git log --all --format=%B | grep -ci 'co-authored-by'
```

- **Pass:** one identity (the owner account; a `GitHub <noreply@github.com>` committer is acceptable only if the owner accepts it), zero co-author lines.
- **Fail:** the history must be rewritten. The agent prepares it and the owner runs the force push:
  1. Back up first: `git bundle create ../history-backup-<date>/<repo>.bundle --all`.
  2. Rewrite with `git filter-repo` using a mailmap (every other identity → the owner account) and a message callback that drops `Co-Authored-By` and "Generated with" lines. Rebuild merge commits the same way.
  3. Write a script `push-rewritten-history.ps1` beside the repos that runs `git push --force-with-lease` for each rewritten repo, with retries, and pushes large repos in smaller pieces if GitHub times out (HTTP 408 or curl 55).
  4. Stop and ask the owner to run it. Agents never force-push `main` themselves.
  5. Afterwards check the repo's contributors page on GitHub: only the owner account.

### B2. Only `main` remains

Delete every merged branch locally and on GitHub. **Check:** `git ls-remote --heads origin` lists only `main`.

### B3. Contracts live on testnet

- Deploy with the repo's script. `deployments/testnet.json` holds each contract id.
- The README has a deployment table: contract, id, explorer link (`https://stellar.expert/explorer/testnet/contract/<id>`), deploy transaction, ledger and deployer account.
- **Check:** each explorer link opens and a read-only call (`stellar contract invoke ... --send=no`) returns live state.

### B4. Web app live on Vercel (free)

1. The owner runs `npx vercel login` once in the terminal. Never ask for or paste a Vercel token in chat.
2. `npx vercel link` in the web repo. Then undo its side effects: it adds `.env*` to `.gitignore`, which would hide `.env.example`; replace that line with `/.vercel/`. It may also write a token into `.env.local`; confirm that file is git-ignored.
3. Set every `NEXT_PUBLIC_*` (or equivalent) variable for Production and Preview with `vercel env add`. Pipe values through stdin. Values with `;` or spaces (such as the network passphrase) break on Windows `cmd`, so pass them with `--type config` on stdin.
4. `npx vercel deploy --prod`. The project is not git-connected, so redeploy this way after every change to `main`.
5. Add the live link near the top of the README ("Try it: ...") and as the repo's GitHub homepage.

Services (oracles, bots, APIs) do not have to be hosted to apply. Document how to run them. If live data is wanted, the free route is a scheduled GitHub Actions job plus a free Postgres (for example Neon). Moving signing keys into GitHub secrets needs the owner's explicit yes, and the owner creates the database and adds its URL as a secret.

### B5. Check the live site like a user

Run all of these against the live URL in a browser:

- [ ] Every page in the nav returns 200 and shows real testnet data, not mock data.
- [ ] A detail page with a real id loads; a made-up id shows a "does not exist" message; an unknown path shows the 404 page.
- [ ] "Connect wallet" opens the wallet picker. **Closing the picker shows no error.** Stellar Wallets Kit rejects `authModal()` with `{ code: -1 }` on close; treat that as a cancel, not a failure.
- [ ] Pages behind a wallet say so plainly when no wallet is connected.
- [ ] At 375 px wide: no horizontal scroll (`document.documentElement.scrollWidth === clientWidth`), nav and buttons usable.
- [ ] No console errors apart from the deliberate 404 test.

Fix what fails, then redeploy and check again.

### B6. Threat model

`docs/THREAT_MODEL.md` in the contracts repo: assets, actors, trust assumptions (admin, oracles, quorum), attacks with their mitigations, and open problems, each linked to a Wave issue. Link it from `SECURITY.md` and the README.

### B7. Metadata and CI

- GitHub description, topics (`stellar`, `soroban`, plus the domain) and homepage set for each repo.
- `package.json` / `Cargo.toml`: `repository`, `homepage`, `bugs`, `license`.
- CI is green on `main`. Generate lockfiles with the same npm major version CI uses (for example `npx npm@10 install`), or `npm ci` fails in CI.
- `.gitignore` covers build output (`*.wasm`, `target/`, `.next/`, `node_modules/`) but keeps test fixtures that tests need (`!testdata/*.wasm`).

### B8. Run the drips-wave-readiness skill

Run the `drips-wave-readiness` skill (see `09-agent-skills.md`) on every repo. Fix every FAIL, fix warnings where reasonable, and write the final score per repo into `HANDOFF.md`. **Check:** every repo is READY.

### B9. Wave issues

8 to 12 open issues per repo, written to `05-waves-and-issues.md` (context, acceptance criteria, code pointers, a 100, 150 or 200 point level). Known weaknesses from the threat model become issues.

### B10. Demo video

Optional. If one is recorded (`npm run demo` with Playwright and ffmpeg), keep it **out of git** unless the owner asks for it. A video in history makes pushes fail and forces a rewrite.

### B11. Application answers file

Write `<org-folder>/drips-application-answers.txt` (beside the repos, not inside one) with:

- **Previous participation:** leave unticked unless the project really took part.
- **Planned issues:** grouped by repo, built from the real open issue titles (`gh issue list`), never invented.
- **Repo relationship:** what each repo is and how they depend on each other.
- **Supporting links:** live site, each repo, the threat model, an explorer link to the main contract.
- **Short description:** one sentence.

The form warns that inaccurate answers can disqualify the project, so every statement must be true of the repos today.

### B12. Hand over to the owner

Update `HANDOFF.md` to "Launch done", with the readiness scores, live links and the answers file path. Then tell the owner how to apply:

1. Sign in at https://drips.network/wave with the **owning GitHub account** (sign out of other accounts first).
2. Maintainers → Orgs and Repos → install the Drips GitHub App on the organization, with access to its repos.
3. Apply the repos to Stellar Wave and paste the answers file.
4. Limits: 5 repos per account per Wave cycle, and per organization; rejected applications still count. Each owning account has its own 5. The owner decides which repos go in.
5. After approval: Maintainers → Issues → set each issue's complexity.

Applying is the owner's action. Agents never submit the application.
