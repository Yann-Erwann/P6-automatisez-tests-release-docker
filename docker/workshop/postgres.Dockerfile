FROM golang:1.27.5-alpine@sha256:373193bcdbf03ded14f4fce730caddd5fd877bebf719d7829c50a75589e45c8d AS gosu
# Upstream tag 1.20 is commit 29b939aa5bd4dc588af765b8248f6e39150d2565.
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
RUN module=github.com/tianon/gosu@v0.0.0-20261025094355-29b939aa5bd4 \
    && go mod download -json "$module" > /tmp/gosu-module.json \
    && grep -F '"Sum": "h1:1SHWv8GcArm5ipwzlVf6Xp4e9mAvzBVlfrkxJTCh4jc="' /tmp/gosu-module.json \
    && go install -trimpath -ldflags='-d -w' "$module" \
    && go version -m /go/bin/gosu

FROM postgres:17-alpine@sha256:cc4e2396139bef278ab10859a6c70354cdf388d845381a01ca0aadce12f104c0
COPY --from=gosu --chmod=0755 /go/bin/gosu /usr/local/bin/gosu
