#!/usr/bin/env bash
# Lists everything in local repos or a GitHub account that can run on metered computers, call paid APIs or use up
# Vercel limits. Each Vercel line starts with the [meter] it fills; the fixes are in references/vercel.md.
# Read-only: it reads files and the GitHub API and changes nothing.
#
#   bash check-spend.sh path/to/repo [more ...]
#   bash check-spend.sh --github <user-or-org>     (uses gh; set GH_TOKEN to pick an account)

set -u
found=0
say() { printf '%s\n' "$*"; }
hit() { found=$((found + 1)); printf '  ! %s\n' "$*"; }

# files in a project that match a pattern, skipping installed packages and build output
SKIP=(--exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.open-next --exclude-dir=dist --exclude-dir=build
  --exclude-dir=out --exclude-dir=.vercel --exclude-dir=.wrangler --exclude-dir=.git --exclude-dir=.claude)
CODE=(--include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.mjs')
code_with() { grep -rlE "$2" "$1" "${CODE[@]}" "${SKIP[@]}" 2>/dev/null | sed "s|^$1/||" | grep -vE '(^|/)public/|\.min\.|\.(test|spec|config)\.' ; }
some() { local n; n=$(printf '%s\n' "$1" | wc -l | tr -d ' '); printf '%s' "$(printf '%s\n' "$1" | head -3 | paste -sd ',' - | sed 's/,/, /g')"; [ "$n" -gt 3 ] && printf ' and %s more' $((n - 3)); }

# drop browser components: they don't run on Vercel's functions
server_only() { while IFS= read -r f; do head -5 "$1/$f" | grep -qE "^[[:space:]]*['\"]use client" || printf '%s\n' "$f"; done; }

check_vercel() {
  local dir="${1%/}" pkg="$1/package.json" conf="" f
  for f in vercel.json vercel.ts vercel.toml; do [ -f "$dir/$f" ] && conf="$dir/$f"; done
  if [ -z "$conf" ] && [ ! -f "$dir/.vercel/project.json" ] && ! grep -qs '"@vercel/' "$pkg"; then return; fi
  say "  Vercel project"

  # the apps inside this project: the folder itself, or each folder with a Next.js config (monorepos)
  local apps; apps=$(find "$dir" -maxdepth 4 \( -name node_modules -o -name .git -o -name .next -o -name .claude \) -prune -o -name 'next.config.*' -print 2>/dev/null | while IFS= read -r f; do dirname "$f"; done | sort -u)
  local next=1; [ -n "$apps" ] || { apps="$dir"; grep -qs '"next"' "$pkg" || next=0; }
  local a rel kb big

  # what each deployment stores
  while IFS= read -r a; do
    rel="public"; [ "$a" != "$dir" ] && rel="${a#"$dir"/}/public"
    # a plain site with no build step deploys its whole folder
    if [ ! -d "$dir/$rel" ]; then { [ ! -f "$pkg" ] && rel="."; } || continue; fi
    kb=$(find "$dir/$rel" \( -name node_modules -o -name .git -o -name .vercel \) -prune -o -type f -exec du -k {} + 2>/dev/null | awk '{s+=$1} END {print s+0}')
    [ "$kb" -gt 20480 ] && hit "[Deployment Storage] ${rel/#./the whole folder} is $((kb / 1024)) MB, part of the output of each deployment (less anything in .vercelignore)"
    big=$(find "$dir/$rel" \( -name node_modules -o -name .git -o -name .vercel \) -prune -o -type f -size +5120k -print 2>/dev/null | sed "s|^$dir/||;s|^\./||")
    [ -n "$big" ] && hit "[Deployment Storage, Fast Data Transfer] files over 5 MB: $(some "$big")"
  done <<< "$apps"
  if ! { [ -n "$conf" ] && grep -qE 'deploymentEnabled|ignoreCommand' "$conf"; }; then
    if git -C "$dir" remote 2>/dev/null | grep -q .; then hit "[Deployment Storage, builds] no rule limiting which pushes deploy; if Git is connected, each push can make a deployment"; fi
  fi
  if [ -n "$conf" ]; then
    grep -qE '"?crons"?[[:space:]]*[:=]|\[\[crons' "$conf" && hit "[Fluid Active CPU] Vercel cron in ${conf##*/}"
tr '\n' ' ' < "$conf" | grep -oE 'regions"?[[:space:]]*[:=][[:space:]]*\[[^]]*\]' | grep -q ',' && hit "[Functions Storage] more than one region in ${conf##*/}"
  fi

  # code that runs or asks for data more than it needs to
  while IFS= read -r a; do for f in middleware proxy src/middleware src/proxy; do
    for e in ts js; do [ -f "$a/$f.$e" ] && ! grep -q 'matcher' "$a/$f.$e" && hit "[Fluid Active CPU, CDN Requests] $f.$e has no matcher, so it runs on every request"; done
  done; done <<< "$apps"
  local l
  if [ "$next" = 1 ]; then
  l=$(code_with "$dir" "force-dynamic|revalidate[[:space:]]*=[[:space:]]*0([^0-9]|$)|cache:[[:space:]]*['\"]no-store" | server_only "$dir")
  [ -n "$l" ] && hit "[Fluid Active CPU] runs on every visit instead of being cached: $(some "$l")"
  l=$(code_with "$dir" "revalidate[[:space:]]*[:=][[:space:]]*[1-9][0-9]?([^0-9_]|$)")
  [ -n "$l" ] && hit "[ISR Writes] refreshes more often than every 100 seconds: $(some "$l")"
  fi
  l=$(code_with "$dir" "refetchInterval:[[:space:]]*[0-9]|refreshInterval:[[:space:]]*[0-9]|setInterval\([^)]*(fetch|refetch|mutate|poll|load)")
  [ -n "$l" ] && hit "[CDN Requests] asks for data on a timer: $(some "$l")"

  # images
  l=$(code_with "$dir" "from ['\"]next/image['\"]")
  if [ -n "$l" ]; then
    local nc; nc=$(find "$(printf '%s\n' "$apps" | head -1)" -maxdepth 1 -name 'next.config.*' 2>/dev/null | head -1)
    if [ -z "$nc" ] || ! grep -qE 'unoptimized:[[:space:]]*true' "$nc"; then
      { [ -z "$nc" ] || ! grep -q 'minimumCacheTTL' "$nc"; } && hit "[Image Transformations] next/image is used without a long minimumCacheTTL"
      [ -n "$nc" ] && grep -qE "hostname:[[:space:]]*['\"]\*\*['\"]" "$nc" && hit "[Image Transformations] ${nc##*/} lets images from any site be optimized"
    fi
  fi

  # paid add-ons
  if [ -f "$pkg" ]; then
    for f in blob kv postgres edge-config analytics speed-insights sandbox workflow; do grep -q "\"@vercel/$f\"" "$pkg" && hit "Vercel add-on with its own usage limits: @vercel/$f"; done
    grep -q '"@ai-sdk/gateway"' "$pkg" && hit "Vercel AI Gateway: @ai-sdk/gateway (needs its own budget)"
  fi
}

check_local() {
  local dir="$1"
  [ -d "$dir" ] || { say "skip: $dir is not a folder"; return; }
  say "== $dir"

  # GitHub-side runners
  if [ -d "$dir/.github/workflows" ]; then
    for f in "$dir"/.github/workflows/*.yml "$dir"/.github/workflows/*.yaml; do
      [ -e "$f" ] || continue
      local on; on=$(grep -E '^\s*(push|pull_request|schedule|cron|workflow_dispatch)' "$f" | tr -s ' ' | tr '\n' ' ')
      hit "GitHub Actions workflow: ${f#"$dir"/}  (${on:-triggers unclear})"
    done
  fi
  [ -f "$dir/.github/dependabot.yml" ] && hit "Dependabot schedule: .github/dependabot.yml (opens PRs that can start workflows)"
  [ -d "$dir/.devcontainer" ] && hit "Dev container: .devcontainer/ (bills only if used in Codespaces)"
  [ -f "$dir/.gitattributes" ] && grep -q 'filter=lfs' "$dir/.gitattributes" && hit "Git LFS in use (storage and bandwidth can bill)"

  # Cloudflare config
  for w in "$dir"/wrangler.toml "$dir"/wrangler.json "$dir"/wrangler.jsonc; do
    [ -f "$w" ] || continue
    grep -qE 'crons' "$w" && hit "Cloudflare cron trigger in ${w##*/}: $(grep -oE 'crons[^]]*]' "$w" | head -1)"
    for b in ai browser durable_objects queues r2_buckets vectorize hyperdrive; do
      grep -qE "(\"$b\"|^\[+$b\b|^$b\s*=)" "$w" && hit "Cloudflare usage-billed binding in ${w##*/}: $b"
    done
  done

  # Paid API calls in code (first few files each)
  local src=()
  for s in src app lib pages api functions worker server scripts; do [ -d "$dir/$s" ] && src+=("$dir/$s"); done
  [ ${#src[@]} -gt 0 ] || src=("$dir")
  local pat='api\.anthropic\.com|@anthropic-ai/sdk|api\.openai\.com|from "openai"|replicate\.com|fal\.(ai|run)|elevenlabs|generativelanguage\.googleapis'
  local files; files=$(grep -rlE "$pat" "${src[@]}" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.mjs' --include='*.py' \
    --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.open-next --exclude-dir=dist --exclude-dir=.wrangler 2>/dev/null | head -8)
  if [ -n "$files" ]; then
    while IFS= read -r f; do hit "Calls a paid API: ${f#"$dir"/}"; done <<< "$files"
  fi

  check_vercel "$dir"
}

check_github() {
  local owner="$1"
  command -v gh >/dev/null || { say "gh is not installed"; exit 1; }
  say "== GitHub: $owner"
  local repos; repos=$(gh repo list "$owner" --limit 500 --json name --jq '.[].name') || exit 1
  local n=0
  while IFS= read -r r; do
    [ -n "$r" ] || continue
    n=$((n + 1))
    local wf runs
    wf=$(gh api "repos/$owner/$r/actions/workflows" --jq '[.workflows[] | "\(.name) [\(.state)]"] | join(", ")' 2>/dev/null)
    runs=$(gh api "repos/$owner/$r/actions/runs?per_page=1" --jq '.total_count' 2>/dev/null)
    if [ -n "$wf" ] || [ "${runs:-0}" != "0" ]; then
      local last; last=$(gh api "repos/$owner/$r/actions/runs?per_page=1" --jq '.workflow_runs[0].created_at // ""' 2>/dev/null)
      hit "$r: workflows: ${wf:-none left}; runs ever: ${runs:-?}${last:+; last run $last}"
    fi
    gh api "repos/$owner/$r/contents/.github/dependabot.yml" >/dev/null 2>&1 && hit "$r: Dependabot schedule"
  done <<< "$repos"
  say "  checked $n repos"
  say "  (budgets and payment methods aren't visible here: see references/limits.md)"
}

if [ "${1:-}" = "--github" ]; then
  [ -n "${2:-}" ] || { say "usage: check-spend.sh --github <user-or-org>"; exit 2; }
  check_github "$2"
else
  [ $# -gt 0 ] || set -- .
  for d in "$@"; do check_local "$d"; done
fi

say ""
if [ "$found" -eq 0 ]; then say "Nothing found that can bill or use up a limit on its own."; else say "$found thing(s) that can bill or use up a limit. Ask before keeping or adding any of them."; fi
