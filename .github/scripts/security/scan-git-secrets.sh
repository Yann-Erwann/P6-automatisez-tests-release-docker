#!/usr/bin/env bash
set -euo pipefail
umask 077
raw=$(mktemp "$RUNNER_TEMP/gitleaks-XXXXXXXX")
trap 'rm -f -- "$raw"' EXIT
status=0
"$RUNNER_TEMP/source-tools/gitleaks" git --log-opts=HEAD --redact=100 --no-banner --no-color \
  --config .github/config/gitleaks.toml --report-format sarif --report-path "$raw" --exit-code 23 . || status=$?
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
