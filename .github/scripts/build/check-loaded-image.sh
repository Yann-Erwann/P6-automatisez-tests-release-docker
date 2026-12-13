#!/usr/bin/env bash
# Comparer l’empreinte de configuration de l’image chargée à celle de la candidate.
set -euo pipefail
image=${1:?Image Docker manquante}
config=${2:?Empreinte de configuration manquante}
[[ "$config" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 1
id=$(docker image inspect --format '{{.Id}}' "$image")
if [[ "$id" == "$config" ]]; then
  exit 0
fi

# Avec certains moteurs containerd, .Id désigne le manifeste. Retrouver la
# configuration de l’unique image linux/amd64 dans l’export du démon.
docker image save --platform linux/amd64 "$image" |
  tar -xOf - manifest.json |
  jq -e --arg path "blobs/sha256/${config#sha256:}" \
    'length == 1 and .[0].Config == $path' > /dev/null || {
    echo "La configuration de $image ne correspond pas à la candidate OCI." >&2
    exit 1
  }
