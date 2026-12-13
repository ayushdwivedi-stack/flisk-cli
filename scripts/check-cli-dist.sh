#!/usr/bin/env bash
# Fails when cli/dist or cli/src/commands/command-specs.generated.ts does not match
# what `npm run build` produces from cli/src (#466).
# Run after building (CI does this in the "📦 Pack CLI and published package smoke test"
# job in .github/workflows/ci.yml; locally use `npm --prefix cli run check:dist`, which
# builds first). cli/dist is gitignored, so new compiled files only show up with
# --ignored and need `git add -f`.
set -euo pipefail

cd "$(dirname "$0")/.."

changes="$(git status --porcelain --ignored -- cli/dist cli/src/commands/command-specs.generated.ts)"
if [[ -z "$changes" ]]; then
  echo "cli/dist is up to date."
  exit 0
fi

printf '%s\n' "$changes"
cat >&2 <<'MSG'

::error::cli/dist is stale: it does not match cli/src.

To fix it in one command from the repository root:

  npm --prefix cli run build && git add -f cli/dist cli/src/commands/command-specs.generated.ts && git commit -s -m "Rebuild cli/dist" && git push

cli/dist is committed so a source checkout runs without a build step, and
the npm package's cli/dist-bundle is built from it. Use `git add -f` for new
files under cli/dist. If you hit a merge conflict in cli/dist or
command-specs.generated.ts, take main's copy and rebuild rather than hand-merging
(see .github/CONTRIBUTING.md#changing-the-cli-source).
Pull requests from forks cannot be fixed by the CI bot; push the commit to
your own branch yourself.
MSG
exit 1
