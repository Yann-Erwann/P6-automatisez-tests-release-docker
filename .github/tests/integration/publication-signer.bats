setup() {
  signer="$BATS_TEST_DIRNAME/../../scripts/security/publication-signer.sh"
  cd "$BATS_TEST_TMPDIR" || return 1
  git init -q
  git config user.name "CI"
  git config user.email "ci@example.invalid"
  mkdir -p .github/workflows
}

checkpoint() {
  git add .github
  git -c commit.gpgsign=false commit --allow-empty -qm fixture
  git rev-parse HEAD
}

@test "le contrôle de signature utilise le chemin du commit publié avant et après le renommage" {
  touch .github/workflows/release.yml
  local old new
  old=$(checkpoint)
  mv .github/workflows/{release,reusable-release}.yml
  new=$(checkpoint)
  run bash "$signer" "$old"
  [ "$status" -eq 0 ]
  [ "$output" = .github/workflows/release.yml ]
  run bash "$signer" "$new"
  [ "$status" -eq 0 ]
  [ "$output" = .github/workflows/reusable-release.yml ]
}

@test "le contrôle refuse une branche, un commit sans signataire ou deux chemins concurrents" {
  local revision
  revision=$(checkpoint)
  run bash "$signer" "$revision"
  [ "$status" -ne 0 ]
  touch .github/workflows/{release,reusable-release}.yml
  revision=$(checkpoint)
  run bash "$signer" "$revision"
  [ "$status" -ne 0 ]
  run bash "$signer" HEAD
  [ "$status" -ne 0 ]
}
