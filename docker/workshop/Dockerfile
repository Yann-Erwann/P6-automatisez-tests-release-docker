FROM eclipse-temurin:21-jdk-noble@sha256:43151467884a80872f6b3683c08969a8d07188ce3d0c357da52bb7e931c350c1 AS build
WORKDIR /workspace
COPY gradlew settings.gradle build.gradle ./
COPY gradle/wrapper/ gradle/wrapper/
COPY src/main/java/ src/main/java/
COPY src/main/resources/ src/main/resources/
RUN --mount=type=tmpfs,target=/root/.gradle <<'SH'
set -eu
log=$(mktemp)
trap 'rm -f "$log"' EXIT
temporary="Could not (GET|HEAD) 'https://repo[.]maven[.]apache[.]org/maven2/[^']+'[.] Received status code (429|502|503|504) from server:"
for delay in 30 60 0; do
    status=0
    sh gradlew --no-daemon --console=plain bootWar > "$log" 2>&1 || status=$?
    cat "$log"
    if [ "$status" -eq 0 ]; then exit 0; fi

    # A compiler error or a second, permanent repository error must remain visible immediately.
    if [ "$delay" -eq 0 ] || ! grep -Eq "$temporary" "$log" ||
        grep -Eq 'Compilation failed|(^|[[:space:]])error:|Could not find |^FAILURE: Build completed with [0-9]+ failures' "$log" ||
        grep 'Received status code ' "$log" | grep -Evq "$temporary"; then
        exit "$status"
    fi
    printf 'Maven Central unavailable. Retrying bootWar in %s seconds.\n' "$delay" >&2
    sleep "$delay"
done
SH

FROM eclipse-temurin:21-jre-noble@sha256:d8c4be3c3bfbb003cf84ce7ad32dd73533cee8f21bd8a0a1f9a38eaddcdfd443
RUN apt-get update --error-on=any \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --only-upgrade --no-install-recommends \
         bsdutils libc-bin libc6 libblkid1 libexpat1 libmount1 libsmartcols1 \
         libsqlite3-0 libssl3t64 libuuid1 libzstd1 locales mount openssl tar util-linux \
    && for package in libc6 libc-bin locales; do \
         dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "$package")" ge 2.39-0ubuntu8.13 || exit 1; \
       done \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /workspace/build/libs/*.war /app/workshop-organizer.war
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/workshop-organizer.war"]
