FROM golang:1.27.5-alpine@sha256:373193bcdbf03ded14f4fce730caddd5fd877bebf719d7829c50a75589e45c8d AS gosu
# Upstream tag 1.20 is commit 29b939aa5bd4dc588af765b8248f6e39150d2565.
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
WORKDIR /build
# Keep the upstream gosu revision while selecting the fixed x/sys dependency.
RUN go mod init workshop.local/gosu-build \
    && go get github.com/tianon/gosu@v0.0.0-20261025094355-29b939aa5bd4 golang.org/x/sys@v0.44.0 \
    && grep -Fx 'github.com/tianon/gosu v0.0.0-20261025094355-29b939aa5bd4 h1:1SHWv8GcArm5ipwzlVf6Xp4e9mAvzBVlfrkxJTCh4jc=' go.sum \
    && grep -Fx 'golang.org/x/sys v0.44.0 h1:ildZl3J4uzeKP07r2F++Op7E9B29JRUy+a27EibtBTQ=' go.sum \
    && go mod verify \
    && go build -mod=readonly -trimpath -ldflags='-d -w' -o /go/bin/gosu github.com/tianon/gosu \
    && go version -m /go/bin/gosu

FROM postgres:17-alpine@sha256:cc4e2396139bef278ab10859a6c70354cdf388d845381a01ca0aadce12f104c0
COPY --from=gosu --chmod=0755 /go/bin/gosu /usr/local/bin/gosu
USER postgres
HEALTHCHECK --interval=5s --timeout=5s --start-period=30s --retries=8 \
    CMD pg_isready -q -h 127.0.0.1 -U "${POSTGRES_USER:-postgres}" -d "${POSTGRES_DB:-${POSTGRES_USER:-postgres}}"
