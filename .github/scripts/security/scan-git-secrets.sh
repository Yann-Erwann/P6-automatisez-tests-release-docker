#!/usr/bin/env bash
set -euo pipefail
umask 077
raw=$(mktemp "$RUNNER_TEMP/gitleaks-XXXXXXXX")
trap 'rm -f -- "$raw"' EXIT
status=0
exceptions=.github/config/.gitleaksignore
"$RUNNER_TEMP/source-tools/gitleaks" git --log-opts=HEAD --redact=100 --no-banner --no-color \
  --config .github/config/gitleaks.toml --gitleaks-ignore-path "$exceptions" \
  --report-format sarif --report-path "$raw" --exit-code 23 . || status=$?
if [[ "$status" != 0 && "$status" != 23 ]]; then
  echo "::error::Gitleaks n’a pas terminé son analyse (code $status)."
  exit 1
fi

# Les extraits, messages de commit et identités de l’historique peuvent contenir un secret.
jq -e --argjson status "$status" '
  select(.version == "2.1.0" and (.runs | length == 1) and (.runs[0].results | type == "array")
    and ((.runs[0].results | length > 0) == ($status == 23)))
  | .runs[0].results |= map({
      ruleId, message: {text: "Secret potentiel dans un commit Git."},
      locations: [.locations[] | {physicalLocation: (.physicalLocation | {
        artifactLocation: {uri: .artifactLocation.uri}, region: {startLine: .region.startLine}})}]
    })
' "$raw" > "$RUNNER_TEMP/reports/gitleaks.sarif"

# Un diff partiel du modèle Kubernetes peut omettre « kind: Secret ».
# Vérifier aussi les blobs ajoutés, modifiés ou supprimés après la détection admise.
while IFS=: read -r commit path _; do
  [[ "$commit" =~ ^([a-f0-9]{40}|[a-f0-9]{64})$ ]] || continue
  git cat-file -e "${commit}^{commit}" 2>/dev/null || continue
  git merge-base --is-ancestor "$commit" HEAD || continue
  approved_blob=$(git rev-parse --verify "$commit:$path")
  git log --full-history --diff-merges=separate --no-renames --raw --no-abbrev --format= \
    "$commit..HEAD" -- "$path" > "$raw"
  if ! awk -v approved="$approved_blob" '/^:/ && $4 != approved { exit 1 }' "$raw"; then
    echo "::error::Le modèle $path a changé après la détection Gitleaks approuvée. Une nouvelle revue est requise."
    exit 1
  fi
done < "$exceptions"
