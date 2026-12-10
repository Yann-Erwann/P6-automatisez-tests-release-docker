#!/usr/bin/env bash
# Choisir le chemin du signataire présent dans le commit qui a publié l’image.
set -euo pipefail

commit=${1:?Indiquer le SHA complet du commit de publication}
[[ "$commit" =~ ^([a-f0-9]{40}|[a-f0-9]{64})$ ]] || { echo "SHA de publication invalide" >&2; exit 1; }

current=.github/workflows/reusable-release.yml
previous=.github/workflows/release.yml
paths=$(git ls-tree --full-tree --name-only "${commit}^{commit}" -- "$current" "$previous")
case "$paths" in
  "$current"|"$previous") printf '%s\n' "$paths" ;;
  *) echo "Impossible d’identifier un signataire unique dans le commit $commit" >&2; exit 1 ;;
esac
