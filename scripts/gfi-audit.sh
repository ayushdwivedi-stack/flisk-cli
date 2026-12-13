#!/usr/bin/env bash
# Audit open "good first issue" hygiene and print the summary table (#236).
# Usage:
#   scripts/gfi-audit.sh [--repo owner/name]... [--details] [--json] [--check] [--max-share 25]
# Uses GITHUB_TOKEN or GH_TOKEN when set; works unauthenticated for public repos.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec node "$SCRIPT_DIR/gfi-audit.mjs" "$@"
