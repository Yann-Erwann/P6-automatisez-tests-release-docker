# P6 · Industrialiser deux applications avec Docker et une CI/CD commune

Emma, responsable chez Web Device 34, veut pouvoir livrer deux applications indépendamment et réutiliser la même chaîne de tests, de construction d’images et de release. L’équipe dispose des deux starters et de leurs tests. Le premier jalon est d’obtenir un build, un rapport JUnit et une réponse de chaque application sur le poste de développement.

| Application | Frontière d’exécution | Cible sous Docker |
| --- | --- | --- |
| [Olympic Participation Tracker](front/README.md) | Angular charge `assets/mock/olympic.json` avec le site. Il peut démarrer seul. | Nginx sert les fichiers compilés sur `http://localhost`. |
| [Workshop Organizer Web API](back/README.md) | Spring Boot gère les ateliers et les notions. La lecture d’un atelier passe par PostgreSQL. | Un second Compose démarre l’API sur `http://localhost:8080` après la mise à disposition de sa base. |

## État et choix à trancher

Olympic sert les cinq pays du JSON avec Nginx. [Compose Olympic](docker/olympic/docker-compose.yml)

Le choix de la CI dépend de deux accès concrets. Le job doit pouvoir publier les images et les releases, et l’évaluateur doit pouvoir les consulter pour les deux projets. GitHub Actions avec GitHub Container Registry (GHCR) et GitLab CI avec le registre GitLab sont admis. Le déclencheur de release reste aussi à choisir. [Registre des décisions](adr/README.md)

## Démarrer avec Docker Compose

### Olympic

```bash
docker compose -f docker/olympic/docker-compose.yml up -d
curl -fsS http://127.0.0.1/assets/mock/olympic.json
```

Ouvrir `http://localhost` pour voir les cinq pays. Si le port 80 est occupé, définir `OLYMPIC_PORT` avant le démarrage et ouvrir le port choisi. Pour arrêter le site, utiliser `docker compose -f docker/olympic/docker-compose.yml down`.

## Prendre en main les starters

Les deux dossiers fournis, `front/` et `back/`, restent intacts pendant le projet. Exécuter installations, tests, builds et démarrages dans des copies de travail hors du dépôt. Cette règle couvre aussi le JSON olympique et les fichiers générés par Angular ou Gradle.

### 1. Tester Angular dans une copie de travail

Le verrou npm fixe Angular et sa CLI à **20.3.7**. Le README Angular cite encore Angular 14.1 et Node 20.11.0. La CLI verrouillée demande Node `^20.19.0 || ^22.12.0 || >=24.0.0`. L’exemple utilise la version 20.20.2 disponible via `mise`. Prévoir Chrome pour les tests Karma. [Verrou npm](front/package-lock.json) · [Scripts npm](front/package.json) · [Configuration Karma](front/karma.conf.js)

Depuis la racine du dépôt, créer une copie temporaire et y lancer les commandes Angular.

```bash
(
  set -e
  copie_front=$(mktemp -d /tmp/p6-olympic.XXXXXXXX)
  cp -R front/. "$copie_front"
  cd "$copie_front"
  pwd
  mise exec node@20.20.2 -- npm ci
  mise exec node@20.20.2 -- npm test
  mise exec node@20.20.2 -- npm run build
  find dist/olympic-games-starter -name index.html
  mise exec node@20.20.2 -- npm start
)
```

Ouvrir `http://localhost:4200` et vérifier que la page affiche les cinq pays du JSON. Karma est configuré pour écrire ses rapports sous `reports/`. Le dossier contenant l’`index.html` compilé est celui dont le contenu devra être servi dans `/app` par Nginx. [Données fournies](front/src/assets/mock/olympic.json) · [Configuration du build](front/angular.json) · [Configuration Nginx](front/nginx/nginx.conf)

### 2. Tester Spring Boot, puis vérifier sa connexion à PostgreSQL

Le projet utilise un JDK 21, Spring Boot 3.2.4 et le wrapper Gradle 8.7. Gradle génère les interfaces Java à partir d’OpenAPI avant la compilation. Depuis la racine du dépôt, dans un deuxième terminal, extraire les fichiers du starter Java versionnés au commit courant. Gradle télécharge ses dépendances et écrit ses caches dans l’espace temporaire. Les rapports JUnit et le WAR se trouvent dans la copie, sous `$copie_back/back/build/test-results/test/` et `$copie_back/back/build/libs/`. [Build Gradle](back/build.gradle) · [Wrapper](back/gradle/wrapper/gradle-wrapper.properties)

```bash
copie_back=$(mktemp -d /tmp/p6-workshops.XXXXXXXX) && (
  set -e
  git archive --output="$copie_back/starter.tar" HEAD back
  tar -xf "$copie_back/starter.tar" -C "$copie_back"
  cd "$copie_back/back"
  GRADLE_USER_HOME="$copie_back/gradle-cache" \
    mise exec java@temurin-21.0.13.1+2.0.LTS -- bash gradlew test bootWar
)
```

Les tests de services simulent les repositories. Pour vérifier le trajet HTTP jusqu’à la base, lancer ensuite l’API avec un PostgreSQL de recette. Dans le Compose fourni, l’adresse `db:5432` est interne au réseau des conteneurs. Pour un `bootRun` sur l’hôte, cet exemple démarre une instance temporaire du même PostgreSQL 13 sur le port local 15432, avec son propre stockage. Dans le terminal où `copie_back` est définie, choisir un mot de passe pour cet essai.

```bash
read -rs -p 'Mot de passe PostgreSQL de recette : ' SPRING_DATASOURCE_PASSWORD
printf '\n'
export SPRING_DATASOURCE_PASSWORD
db_recette=$(POSTGRES_PASSWORD="$SPRING_DATASOURCE_PASSWORD" docker run --detach --rm \
  --publish 127.0.0.1:15432:5432 --env POSTGRES_DB=workshopsdb \
  --env POSTGRES_USER=workshops_user --env POSTGRES_PASSWORD postgres:13)
docker exec "$db_recette" pg_isready -h 127.0.0.1 -U workshops_user -d workshopsdb
```

Relancer `pg_isready` jusqu’à lire `accepting connections`, puis démarrer l’API. Pour utiliser une base de recette existante, fournir son URL, son utilisateur et son mot de passe via `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` et `SPRING_DATASOURCE_PASSWORD`. [Configuration de la connexion](back/src/main/resources/application.properties)

```bash
(
  set -e
  cd "${copie_back:?}/back"
  SPRING_DATASOURCE_URL=jdbc:postgresql://127.0.0.1:15432/workshopsdb \
    SPRING_DATASOURCE_USERNAME=workshops_user \
    GRADLE_USER_HOME="$copie_back/gradle-cache" \
    mise exec java@temurin-21.0.13.1+2.0.LTS -- bash gradlew bootRun
)
```

Dans un autre terminal, `curl -i http://localhost:8080/api/workshops` doit renvoyer **HTTP 200** et un tableau JSON, éventuellement vide. Après l’essai sur la base temporaire, interrompre `bootRun` avec Ctrl+C, arrêter son conteneur avec `docker stop "$db_recette"` et exécuter `unset SPRING_DATASOURCE_PASSWORD` dans le terminal d’origine. [Contrat de l’API](back/src/main/resources/specs/openapi.yaml)

## Passer du poste local à la livraison

Placer les livrables d’industrialisation en dehors de `front/` et de `back/`. Cela comprend les Dockerfiles, les fichiers Compose de la mission, le lanceur de tests commun et les configurations CI/CD et `semantic-release`. Lors de la fabrication des images, les sources des deux starters servent d’entrées en lecture seule.

### Construire l’image Olympic

Depuis la racine, utiliser Docker avec BuildKit. Chaque commande prend pour contexte le seul starter concerné. Le fichier `Dockerfile.dockerignore` placé à côté de chaque Dockerfile limite les fichiers transmis au constructeur.

```bash
docker build -f docker/olympic/Dockerfile -t olympic-games:0.1.3 front/
```

Le premier build utilise Node 22 et le verrou npm. Nginx sert ensuite le contenu de `dist/olympic-games-starter/browser/` sur le port 80 avec la configuration du starter. Pour vérifier le site, lancer la commande suivante, ouvrir `http://127.0.0.1:8081` et retrouver les cinq pays. Ctrl+C arrête le conteneur. [Dockerfile Angular](docker/olympic/Dockerfile) · [Configuration Nginx](front/nginx/nginx.conf)

```bash
docker run --rm -p 127.0.0.1:8081:80 olympic-games:0.1.3
```

### Tests et release

Après la recette des deux environnements Compose, le lanceur commun doit produire les rapports JUnit XML sous `test-results/`. Pour chaque application, le pipeline doit relier le rapport au commit testé, publier l’image avec une référence identifiant branche et SHA, puis utiliser `semantic-release` pour produire la release, son changelog et le tag d’image correspondant à la version. Le livrable final est un TXT ou PDF donnant accès aux deux applications industrialisées.

Pour préparer une contribution, consulter les règles de protection du starter et les conventions de branche et de commit. [Conventions de contribution](CONTRIBUTING.md)
