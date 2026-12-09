# Workshop Organizer Web API

Welcome to the Workshop Organizer Web API! This application is designed to facilitate workshops open to the public. Whether you’re organizing coding bootcamps, art classes, or any other type of workshop, this API will help manage registrations, schedules, and resources.

## Table of Contents

1. Context
2. Technical Overview
3. Building and Running
4. Testing
5. Packaging
6. Publishing to GitLab Registry

## Context

Workshops play a crucial role in fostering learning and collaboration. Our application aims to streamline the workshop organization process, making it easier for organizers to manage participants, sessions, and materials. Whether you're a seasoned workshop host or just starting out, this API has got you covered!

## Technical Overview

- **Java Development Kit (JDK):** We use **JDK 21**, tested with **Adoptium**, to power our application.
- **Database:** Our backend relies on a **PostgreSQL 13** database for data storage.
- **Build Tool:** We leverage **Gradle 8.7** for managing dependencies and building the project.
- **Spring Boot:** Our application is based on **Spring Boot 3.2.4**, which provides a robust framework for creating RESTful APIs.
- **Application Server:** Our application can run on Tomcat server that require version 10.1.24.

## Building and Running

Run the commands below from `back/`. Use JDK 21 for local builds. Both the local API and Docker Compose read the database password from the environment. In Bash, enter it at the prompt so its value stays out of shell history.

```bash
IFS= read -r -s -p 'PostgreSQL password: ' SPRING_DATASOURCE_PASSWORD
printf '\n'
export SPRING_DATASOURCE_PASSWORD
```

### Run with Gradle

Start PostgreSQL with the database `workshopsdb` and the role `workshops_user` available on `localhost:5432`. Enter the password for that role. Then compile and launch the API with the Gradle wrapper, or start the application class from an IDE with the same environment.

```bash
bash gradlew clean compileJava
bash gradlew bootRun
```

### Run with Docker Compose

The supplied Compose file expects the application image `workshop-organizer` to have been built or loaded locally. With that image available and the password exported, start PostgreSQL and the API.

```bash
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.yml up -d
```

Compose passes the same password to Spring and to PostgreSQL for initial database setup. For an existing database, supply the role’s current password. Once the API is ready, `curl -i http://localhost:8080/api/workshops` should return HTTP 200.

## Configuration

| Environment variable | Purpose |
| --- | --- |
| `SPRING_DATASOURCE_URL` | JDBC URL. Local runs default to `jdbc:postgresql://localhost:5432/workshopsdb`. Compose uses the `db` service hostname. |
| `SPRING_DATASOURCE_USERNAME` | Database role. The default is `workshops_user`. |
| `SPRING_DATASOURCE_PASSWORD` | Password for the database role. Supply it when running Spring locally. Compose requires a nonempty value. |

## Testing

We take testing seriously! To verify the correctness of our application, run the following command:

```bash
bash gradlew clean test
```

During execution junit reports are generated in the `build/test-results/test` folder.

## Packaging

When you’re ready to package the application for deployment, create a deployable WAR file:

```bash
bash gradlew bootWar
```

The generated war file can be used with many application servers such as Tomcat, Wildfly...

## Publishing to GitLab Registry

To publish your application to a GitLab registry, follow these steps:

1. Set up your GitLab project.
2. Ensure you have the following environment variables configured:

   - GITLAB_PROJECT_ID: The ID of your GitLab project.
   - GITLAB_TOKEN_NAME: The name of the GitLab access token.
   - GITLAB_TOKEN: Your GitLab access token.

3. Execute the following command to publish your application:
   ```bash
   bash gradlew publish
   ```
   Remember to replace placeholders with actual values specific to your project.

Feel free to enhance this README with additional details, such as API endpoints, security considerations, and deployment instructions. Happy organizing! 🚀
