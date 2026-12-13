# Branch ruleset snapshots

These JSON files are GitHub ruleset API request bodies and the checked-in record
of the repository's active rulesets. Keep them in sync with **Settings → Rules →
Rulesets** when protection changes. `scripts/check-ruleset-snapshots.mjs` compares
the snapshots with the live API; the scheduled required-checks drift workflow
reports differences in one issue. GitHub does not apply these files
automatically, and the repository ruleset API requires an Administration write
token.

## Active `main` ruleset (`main.json`, ruleset id `28231977`)

`main.json` defines the `main: require pull request` ruleset targeting `~DEFAULT_BRANCH`:

- **Required status checks (`required_status_checks`)**:
  - `📋 Summary` — aggregate CI gate from `.github/workflows/ci.yml` (fails if any selected check fails, including lint, typecheck, fuzz, schema, unit tests, repo script checks, and package smoke tests).
  - `🧐 PR summary review` — verifies the PR description has a plain-language summary and completed verification notes.
  - Strict up-to-date branch checks (`strict_required_status_checks_policy`) are disabled so PRs are not forced to rebase on every merge.
  - Note: `gel / GEL guards` is intentionally not listed until it consistently completes within its timeout on pull requests.
- **Pull request reviews (`pull_request`)**: requires 1 approving review and sets `dismiss_stale_reviews_on_push: true` so pushes after approval require re-review.
- **Bypass policy (`bypass_actors`)**: `RepositoryRole` `5` (Repository Admin) is restricted to `bypass_mode: "pull_request"` rather than `"always"`. Admins cannot push directly to `main` and may only bypass inside a pull request for documented emergencies (for example, an upstream CI outage or an unrelated workflow audit failure).
- **Branch safety**: blocks branch deletion (`deletion`) and force pushes (`non_fast_forward`).

### Applying `main.json` to GitHub (repository admins)

```bash
gh api -X PUT repos/flisk-sh/flisk-cli/rulesets/28231977 --input .github/rulesets/main.json
gh api repos/flisk-sh/flisk-cli/rulesets/28231977 --jq '.rules[].type'
```

Verify the live ruleset matches the snapshot with:

```bash
node scripts/check-ruleset-snapshots.mjs --file main.json
```

## Adding required checks and release branches

When adding a required check, merge the workflow that produces it first, then
add that check to the live GitHub rulesets. This avoids requiring a status
context before GitHub can run it from the default branch. Required checks in
`main.json` are validated against `.github/ci-inventory.json` by
`scripts/check-ci-inventory.mjs`.

`releases.json` records the target review and safety requirements for
`release/*` and `releases/**/*` branches without a merge queue.

Both rulesets require one human approval. Automated PR checks can reject
incomplete PR summaries, but GitHub bots and AI reviews do not count as human
approvals for OpenSSF Scorecard's Code-Review check.
