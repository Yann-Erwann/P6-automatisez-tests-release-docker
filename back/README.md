# Workshop Organizer Web API

Workshop permet de créer et de consulter des ateliers et des notions dans PostgreSQL. L’API fonctionne indépendamment du site Olympic.

## Environnement

| Composant | Version utilisée | Référence |
| --- | --- | --- |
| Java | JDK 21 pour compiler, JRE 21 dans l’image finale | [Dockerfile Workshop](../docker/workshop/Dockerfile) |
| Spring Boot | 4.2.0 avec Spring MVC et Spring Data JPA | [Build Gradle](build.gradle) |
| Gradle | 8.14.8 via le wrapper du projet | [Propriétés du wrapper](gradle/wrapper/gradle-wrapper.properties) |
| OpenAPI Generator | 7.28.0 | [Spécification de génération](src/main/resources/specs/openapi.yaml) |
| PostgreSQL | 17.12 dans le Compose P6, pilote JDBC 42.7.15 | [Compose Workshop](../docker/workshop/docker-compose.yml) |

Le WAR exécutable inclut Tomcat. Le wrapper fournit Gradle. Pour lancer directement les services conteneurisés, suivre la [procédure Workshop](../README.md#workshop) depuis la racine du dépôt.

## Préparer une copie locale

Depuis la **racine du dépôt**, dans Bash, copier les fichiers suivis par Git avec leur contenu actuel. Les anciens builds, caches et fichiers Java générés ignorés par Git restent hors de la copie. Conserver ce terminal pour la suite.

```bash
copie_back=$(mktemp -d /tmp/p6-workshops.XXXXXXXX) &&
  (set -o pipefail; git ls-files -z -- back/ | tar -cf - --null -T - | tar -xf - -C "$copie_back") &&
  cd "$copie_back/back" &&
  pwd
```

## Compiler, tester et préparer le WAR

Vérifier que le chemin affiché commence par `/tmp/p6-workshops.`. Le premier lancement télécharge Gradle et ses dépendances. Les deux tests de services utilisent des repositories simulés et fonctionnent sans PostgreSQL.

```bash
export GRADLE_USER_HOME="${copie_back:?}/gradle-cache"
mise exec java@temurin-21.0.13.1+2.0.LTS -- bash gradlew clean compileJava test bootWar
ls build/test-results/test/*.xml build/libs/*.war
```

La tâche `openApiGenerate` génère les interfaces et modèles Java avant la compilation. Les rapports JUnit se trouvent dans `build/test-results/test/` et le WAR dans `build/libs/workshop-organizer-<version>.war`. Le [lanceur commun](../README.md#exécuter-les-tests-en-local-avec-le-lanceur-commun) collecte ses propres copies des XML sous `.artifacts/test-results/spring-boot/`.

## Démarrer avec PostgreSQL

Utiliser une **base de recette isolée**. La [configuration native](src/main/resources/application.properties) utilise le mode Hibernate `update`, qui peut modifier le schéma. Avec une base neuve, le rôle de test doit pouvoir créer les tables. Le [guide racine](../README.md#2-tester-spring-boot-puis-vérifier-sa-connexion-à-postgresql) propose une base temporaire sur le port 15432.

Si vous avez déjà préparé une base de recette sur le port 5432, définir les variables suivantes dans le terminal de la copie. Adapter le port, la base et le rôle à votre instance. Si vous avez choisi la base temporaire du guide racine, garder ses variables de connexion et passer directement au lancement.

```bash
export SPRING_DATASOURCE_URL=jdbc:postgresql://127.0.0.1:5432/workshopsdb
export SPRING_DATASOURCE_USERNAME=workshops_user
read -rs -p 'Mot de passe PostgreSQL de recette : ' SPRING_DATASOURCE_PASSWORD
printf '\n'
export SPRING_DATASOURCE_PASSWORD
```

Choisir un port HTTP libre si 8080 est déjà occupé. Démarrer avec Gradle, puis arrêter le serveur avec Ctrl+C.

```bash
export SERVER_ADDRESS=127.0.0.1
export SERVER_PORT=8080
mise exec java@temurin-21.0.13.1+2.0.LTS -- bash gradlew bootRun
```

Pour tester le WAR dans le même terminal, conserver les variables précédentes et lancer le fichier produit par `bootWar` après avoir arrêté `bootRun`.

```bash
mise exec java@temurin-21.0.13.1+2.0.LTS -- java -jar build/libs/workshop-organizer-*.war
```

Dans un autre terminal, vérifier le port choisi. Cette lecture doit retourner HTTP 200 et un tableau JSON. Une base vide peut retourner `[]`.

```bash
curl -i http://127.0.0.1:8080/api/workshops
```

Après l’essai, arrêter le processus avec Ctrl+C et exécuter `unset SPRING_DATASOURCE_PASSWORD`. Si vous avez lancé la base temporaire, suivre aussi l’étape d’arrêt du guide racine.

## Docker et livraison

Le [Compose P6](../docker/workshop/docker-compose.yml) lance `app` et `db`. PostgreSQL reste sur le réseau interne à l’adresse `db:5432`. Les mots de passe proviennent de deux fichiers privés. Une sonde SQL conditionne le démarrage de l’API, puis Hibernate valide le schéma initialisé par PostgreSQL. Le fichier `back/docker-compose.yml` appartient au starter historique et utilise une configuration différente.

La page [Swagger UI](http://127.0.0.1:8080/) du Compose P6 charge le [contrat de recette](../docker/workshop/openapi.yaml). Le serveur lancé hors Compose sert la [spécification de génération](src/main/resources/specs/openapi.yaml). Les créations renvoient actuellement HTTP 200, alors que la spécification de génération annonce 201.

GitHub Actions publie les images `workshop-organizer` et `workshop-postgres` sur GHCR. Les [releases Workshop](../README.md#produire-les-releases-sémantiques) utilisent les tags `workshop-v<version>`. La publication Maven GitLab déclarée dans Gradle reste indépendante de cette livraison.
