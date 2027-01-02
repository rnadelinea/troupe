#!/usr/bin/env bash
# Only called by the catalog and transit workflows on a hosted runner.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true ]] || exit 1

case "$1" in
  catalog)
    message="chore(catalog): refresh per-city places catalog"
    inputs=(data/cities.json data/curated-places.json data/place-overlay.json
            mcp/rules.mjs scripts/refresh-catalog.mjs scripts/place-filter.mjs)
    ;;
  transit)
    message="chore(transit): refresh times, fares and walks"
    inputs=(data/transit public/catalog/{seoul,busan,osaka,kyoto,nagoya,nara,kanazawa,takayama,taipei,kaohsiung,taichung}.json scripts/*transit.mjs
            scripts/{build-buses,build-timed-buses,build-kyoto-buses,build-walks,check-fares}.mjs)
    ;;
  *) exit 1 ;;
esac

output="public/$1"
files="$output/*.json"
git add -- "$files"
if git diff --cached --quiet -- "$files"; then
  echo "No changes in $output." >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
{
  echo "### Changes in $output"
  echo
  git diff --cached --stat -- "$files" | sed 's/^/    /'
} >> "$GITHUB_STEP_SUMMARY"

if ! git diff --cached --quiet --no-renames --diff-filter=D -- "$files"; then
  echo "::error::A refresh cannot remove published files."
  exit 1
fi
if [[ "$GITHUB_REF" != refs/heads/main || "${PREVIEW:-}" == true ]]; then
  echo "Preview only. Nothing was published." >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi

# Carry the generated files over unrelated pushes, but never publish stale inputs.
gh auth setup-git --hostname github.com
git fetch --no-tags --depth=1 origin refs/heads/main
if ! git diff --quiet HEAD FETCH_HEAD -- "$output" "${inputs[@]}" scripts/refresh-http.mjs \
  scripts/publish-refresh.sh ".github/workflows/refresh-$1.yml" package.json package-lock.json; then
  echo "::error::The $1 inputs or output changed on main. Run the refresh again."
  exit 1
fi
git switch --detach FETCH_HEAD
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git commit -m "$message" -- "$files"
git push origin HEAD:refs/heads/main

# Pushes with this token don't start Pages automatically.
echo "Published $(git rev-parse --short HEAD) to main." >> "$GITHUB_STEP_SUMMARY"
gh workflow run deploy-pages.yml --ref main
