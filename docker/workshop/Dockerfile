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

FROM eclipse-temurin:21-jre-alpine@sha256:5d7689f47d670aca766b9503a70bccc2d73b4eb9221ae8f714ae958313c4ce70
RUN apk upgrade --no-cache && apk add --no-cache curl
WORKDIR /app
COPY --from=build /workspace/build/libs/*.war /app/workshop-organizer.war
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=5 \
    CMD ["curl", "--fail", "--silent", "--head", "--output", "/dev/null", "http://127.0.0.1:8080/index.html"]
ENTRYPOINT ["java", "-jar", "/app/workshop-organizer.war"]
