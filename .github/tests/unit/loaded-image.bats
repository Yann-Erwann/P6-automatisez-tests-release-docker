setup() {
  check="$BATS_TEST_DIRNAME/../../scripts/build/check-loaded-image.sh"
  export PATH="$BATS_TEST_TMPDIR:$PATH" IMAGE_ID
  config="sha256:$(printf 'a%.0s' {1..64})"
  IMAGE_ID="sha256:$(printf 'b%.0s' {1..64})"
  cat > "$BATS_TEST_TMPDIR/docker" <<'STUB'
#!/usr/bin/env bash
case "$*" in
  "image inspect --format {{.Id}} api:ci") echo "$IMAGE_ID" ;;
  "image save --platform linux/amd64 api:ci") tar -cf - -C "$BATS_TEST_TMPDIR" manifest.json ;;
  *) exit 1 ;;
esac
STUB
  chmod +x "$BATS_TEST_TMPDIR/docker"
}

@test "un identifiant de configuration identique évite tout export Docker" {
  IMAGE_ID="$config"
  run bash "$check" api:ci "$config"
  [ "$status" -eq 0 ]
}

@test "un identifiant de manifeste impose une configuration unique et conforme" {
  file="$BATS_TEST_TMPDIR/manifest.json"
  jq -n --arg path "blobs/sha256/${config#sha256:}" '[{Config:$path}]' > "$file"
  run bash "$check" api:ci "$config"
  [ "$status" -eq 0 ]
  run bash "$check" api:ci "sha256:$(printf 'c%.0s' {1..64})"
  [ "$status" -ne 0 ]
  jq -n --arg path "blobs/sha256/${config#sha256:}" '[{Config:$path}, {Config:$path}]' > "$file"
  run bash "$check" api:ci "$config"
  [ "$status" -ne 0 ]
}
