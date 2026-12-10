FROM eclipse-temurin:21-jdk-noble@sha256:43151467884a80872f6b3683c08969a8d07188ce3d0c357da52bb7e931c350c1 AS build
WORKDIR /workspace
COPY gradlew settings.gradle build.gradle ./
COPY gradle/wrapper/ gradle/wrapper/
COPY src/main/java/ src/main/java/
COPY src/main/resources/ src/main/resources/
RUN --mount=type=tmpfs,target=/root/.gradle sh gradlew --no-daemon bootWar

FROM eclipse-temurin:21-jre-noble@sha256:d8c4be3c3bfbb003cf84ce7ad32dd73533cee8f21bd8a0a1f9a38eaddcdfd443
RUN apt-get update --error-on=any \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends libc6 libc-bin locales \
    && for package in libc6 libc-bin locales; do \
         dpkg --compare-versions "$(dpkg-query -W -f='${Version}' "$package")" ge 2.39-0ubuntu8.13 || exit 1; \
       done \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /workspace/build/libs/*.war /app/workshop-organizer.war
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/workshop-organizer.war"]
