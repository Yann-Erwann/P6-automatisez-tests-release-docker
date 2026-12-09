FROM eclipse-temurin:21-jdk-noble AS build
WORKDIR /workspace
COPY gradlew settings.gradle build.gradle ./
COPY gradle/wrapper/ gradle/wrapper/
COPY src/main/java/ src/main/java/
COPY src/main/resources/ src/main/resources/
RUN --mount=type=tmpfs,target=/root/.gradle sh gradlew --no-daemon bootWar

FROM eclipse-temurin:21-jre-noble
WORKDIR /app
COPY --from=build /workspace/build/libs/*.war /app/workshop-organizer.war
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/workshop-organizer.war"]
