# P6 · Industrialiser deux applications avec Docker et une CI/CD commune

Les deux applications démarrent indépendamment. Choisir le parcours Docker pour une recette ou le guide du starter pour développer et tester dans une copie locale. Les commandes partent de la racine du dépôt sauf indication contraire.

| Application | Environnement local | Docker Compose |
| --- | --- | --- |
| [Olympic Participation Tracker](front/README.md) | Angular 22.3.3, CLI 22.3.1, Node.js 22.23.5 et npm 10.9.9 | [Nginx 1.30](#olympic) sert le site et le JSON fourni sur [le port 80](http://127.0.0.1/). |
| [Workshop Organizer Web API](back/README.md) | Spring Boot 4.2.0, Gradle 8.14.8 via le wrapper et JDK 21 | [L’API et PostgreSQL 17.12](#workshop) démarrent ensemble. L’API utilise une JRE 21 et répond sur [le port 8080](http://127.0.0.1:8080/api/workshops). |

Le [lanceur Python](#exécuter-les-tests-en-local-avec-le-lanceur-commun) exécute les suites locales. [GitHub Actions](#vérifier-les-tests-dans-github-actions) exécute npm et Gradle, collecte les rapports JUnit puis qualifie les images. Sur la branche par défaut, le workflow publie les images qualifiées sur GHCR et calcule les [releases de chaque application](#produire-les-releases-sémantiques).

## Démarrer avec Docker Compose

Docker doit disposer de BuildKit et Compose doit accepter `configs.content` et `up --wait`. Vérifier `docker version`, `docker compose version` et l’espace libre pour les images et les volumes. Les essais utilisent Docker 29.9.1 et Compose 5.6.0. Les ports sont publiés sur `127.0.0.1`.

Les deux fichiers Compose de la mission sont sous `docker/`. Les références `olympic-games:0.1.3` et `workshop-organizer:0.2.4` y désignent des images **locales**. Ces noms historiques restent fixes même quand les manifestes changent. Utiliser `--build` au premier démarrage et après modification des sources ou des Dockerfiles. Pour redémarrer les mêmes images déjà construites, omettre cette option.

Dans VS Code, ouvrir la palette de commandes et choisir **Tâches : exécuter la tâche**, puis **P6 · Piloter les services Docker**. Sélectionner la cible puis l’action. **Reprendre** réactive un service en pause. **Arrêter** conserve les conteneurs et le volume PostgreSQL pour le prochain démarrage. Pour Workshop, préparer d’abord le fichier `compose.env` décrit ci-dessous.

Après **Démarrer**, **Reprendre** ou **État**, la tâche vérifie le port publié avec `curl` et affiche le lien cliquable si l’application répond HTTP 200. Aux ports par défaut, les liens ouvrent le [site Olympic](http://127.0.0.1/) et la [liste des ateliers Workshop](http://127.0.0.1:8080/api/workshops).

Avec **VS Code Remote SSH**, faire **Ctrl+clic** (⌘+clic sur macOS) sur le lien dans le terminal de la tâche pour l’ouvrir sur son poste via SSH. Dans l’onglet **Ports**, la colonne **Adresse locale** indique le port attribué sur le poste. Si le transfert manque, choisir **Transférer un port** et saisir le port affiché par la tâche. Pour la liste des ateliers, ouvrir `/api/workshops` sur l’adresse locale de Workshop. [Guide VS Code Remote SSH](https://code.visualstudio.com/docs/remote/ssh#_forwarding-a-port-creating-ssh-tunnel)

### Olympic

```bash
docker compose -f docker/olympic/docker-compose.yml config --quiet
docker compose -f docker/olympic/docker-compose.yml up -d --build --wait
curl -fsS --retry 4 --retry-connrefused "http://127.0.0.1:${OLYMPIC_PORT:-80}/assets/mock/olympic.json"
```

Par défaut, ouvrir `http://localhost` pour voir les cinq pays. Si le port 80 est occupé, exporter `OLYMPIC_PORT` avec un port libre avant le démarrage et ouvrir le port choisi. Pour arrêter le site, utiliser `docker compose -f docker/olympic/docker-compose.yml down`.

### Workshop

Sous Linux, préparer une seule fois les deux secrets hors du dépôt. Le répertoire privé réserve leur accès sur l’hôte à son propriétaire. Les fichiers peuvent ainsi être lus, une fois montés, par les utilisateurs distincts des conteneurs. Conserver ce répertoire pour les démarrages suivants sur le même volume.

```bash
dossier_workshop="${XDG_CONFIG_HOME:-$HOME/.config}/p6-workshop"
(
  set -eu
  umask 077
  mkdir -p "$(dirname "$dossier_workshop")"
  mkdir -m 700 "$dossier_workshop"
  for nom in admin app; do
    valeur=$(openssl rand -hex 32)
    printf '%s' "$valeur" > "$dossier_workshop/$nom"
    chmod 0444 "$dossier_workshop/$nom"
  done
  printf 'WORKSHOP_DB_ADMIN_PASSWORD_FILE="%s/admin"\nWORKSHOP_DB_APP_PASSWORD_FILE="%s/app"\n' \
    "$dossier_workshop" "$dossier_workshop" > "$dossier_workshop/compose.env"
)
```

Si 8080 est occupé, exporter `WORKSHOP_PORT` avec un port libre avant le démarrage. À chaque démarrage, reprendre le même fichier d’environnement. Il contient les chemins des secrets. Le rôle `workshops_user` lit et crée les données métier. Hibernate valide le schéma initialisé par PostgreSQL. [Configuration Workshop](docker/workshop/docker-compose.yml)

```bash
dossier_workshop="${XDG_CONFIG_HOME:-$HOME/.config}/p6-workshop"
docker compose --env-file "$dossier_workshop/compose.env" -f docker/workshop/docker-compose.yml config --quiet
docker compose --env-file "$dossier_workshop/compose.env" -f docker/workshop/docker-compose.yml up -d --build --wait
curl -fsS "http://127.0.0.1:${WORKSHOP_PORT:-8080}/api/workshops"
```

Pour tester le backend dans le navigateur, ouvrir [Swagger UI](http://127.0.0.1:8080/) sur le port de Workshop. En SSH, utiliser l’adresse locale indiquée pour ce port dans VS Code. Swagger UI charge le [fichier OpenAPI de recette](docker/workshop/openapi.yaml), également servi sous `/openapi.yaml`. Si le conteneur existe déjà, la commande Compose ci-dessus applique la configuration.

Dans **GET /workshops**, cliquer sur **Try it out**, puis **Execute**. Sur une base de recette dédiée, créer la notion « Tests API » avec **POST /notions**, puis l’atelier qui lui est associé avec **POST /workshops**. Les deux créations renvoient HTTP 200. Copier l’`id` de la réponse dans **GET /workshops/{workshopId}** pour relire l’atelier.

Sur un volume neuf, la réponse inclut « Workshop 1 », lié à la notion « Docker ». La base utilise le volume nommé `postgres_data` du projet Compose et communique sur le réseau interne. Pour arrêter les services en conservant les ateliers, utiliser la commande suivante.

```bash
docker compose --env-file "$dossier_workshop/compose.env" -f docker/workshop/docker-compose.yml down
```

<details>
<summary>Reprendre une première initialisation interrompue</summary>

Sur un volume neuf, une transaction prépare les tables, le rôle et les droits. Si les deux mots de passe sont identiques, elle échoue et la sonde SQL reste en échec. Vérifier dans les journaux de `db` que le serveur a fini son initialisation et que le script `10-workshop.sql` a échoué. Si `initdb` lui-même a échoué, résoudre d’abord la cause. Pour rejouer la transaction sur le même volume, conserver le secret administrateur et corriger le fichier du secret applicatif.

```bash
(
  set -e
  compose_workshop=(docker compose --env-file "$dossier_workshop/compose.env" -f docker/workshop/docker-compose.yml)
  "${compose_workshop[@]}" up -d --no-deps --force-recreate db
  for essai in {1..30}; do
    "${compose_workshop[@]}" exec -T -u postgres db pg_isready -q -U postgres -d workshopsdb && break
    sleep 1
  done
  "${compose_workshop[@]}" exec -T -u postgres db psql -X -v ON_ERROR_STOP=1 -U postgres -d workshopsdb \
    -f /docker-entrypoint-initdb.d/10-workshop.sql
  "${compose_workshop[@]}" up -d --wait
)
```

</details>

## Prendre en main les starters

Les [conventions de contribution](CONTRIBUTING.md#périmètre-et-exigences) protègent les starters. Les deux guides copient dans `/tmp` le contenu actuel des fichiers suivis, y compris les modifications de travail. Cette méthode laisse les caches, les builds précédents et les sources générées hors de la copie. Utiliser Bash, Git, GNU tar et `mise`.

### 1. Tester Angular dans une copie de travail

Suivre le [guide Olympic](front/README.md#préparer-une-copie-locale) pour installer les dépendances, lancer les cinq tests avec Chrome, produire le build et démarrer Angular sur le port 4200. La CLI provient du [verrou npm](front/package-lock.json). Le site utilise ses propres données statiques et peut fonctionner sans l’API.

### 2. Tester Spring Boot, puis vérifier sa connexion à PostgreSQL

Suivre le [guide Workshop](back/README.md#préparer-une-copie-locale) jusqu’à la création du WAR. Les deux tests de services fonctionnent sans base. Pour vérifier ensuite l’accès aux données avec `bootRun` ou le WAR, utiliser une base de recette dédiée.

#### Base temporaire pour le lancement natif

Dans le terminal de la copie Java, cette option lance PostgreSQL 17.12 sur le port local 15432. Elle utilise l’image de la [release Workshop 1.0.1](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/releases/tag/workshop-v1.0.1) identifiée par son empreinte. Choisir un port libre avec `export PORT_TEST_DB=15433` si besoin. Le stockage de ce conteneur est temporaire. Le Compose P6 et son volume restent indépendants.

```bash
export SPRING_DATASOURCE_USERNAME=workshops_user
export SPRING_DATASOURCE_URL="jdbc:postgresql://127.0.0.1:${PORT_TEST_DB:-15432}/workshopsdb"
repertoire_secret=$(mktemp -d)
secret_recette="${repertoire_secret:?}/password"
openssl rand -hex 32 > "$secret_recette"
chmod 0444 "$secret_recette"
SPRING_DATASOURCE_PASSWORD=$(cat "$secret_recette")
export SPRING_DATASOURCE_PASSWORD
db_recette=$(docker run --detach --rm \
  --publish "127.0.0.1:${PORT_TEST_DB:-15432}:5432" \
  --tmpfs /var/lib/postgresql/data \
  --mount "type=bind,src=$secret_recette,dst=/run/secrets/password,readonly" \
  --env POSTGRES_PASSWORD_FILE=/run/secrets/password \
  --env POSTGRES_DB=workshopsdb --env POSTGRES_USER=workshops_user \
  ghcr.io/yann-erwann/p6-automatisez-tests-release-docker/workshop-postgres@sha256:7e52b803760ac6008ce1286fb5a5e9eefe5b72c7ca41da0a4df2e8d771479165)
for essai in {1..30}; do
  docker exec "${db_recette:?}" pg_isready -h 127.0.0.1 -U workshops_user -d workshopsdb && break
  sleep 1
done
```

Attendre le message `accepting connections`, puis reprendre le [lancement de Workshop](back/README.md#démarrer-avec-postgresql) en conservant ces variables. Une base temporaire neuve peut renvoyer `[]`. Le jeu d’ateliers initial est chargé par le Compose P6.

Après avoir arrêté l’API, arrêter uniquement le conteneur temporaire de ce terminal. Cette opération efface ses données de test.

```bash
docker stop "${db_recette:?}"
unset SPRING_DATASOURCE_PASSWORD SPRING_DATASOURCE_URL SPRING_DATASOURCE_USERNAME
rm -- "${secret_recette:?}"
rmdir "${repertoire_secret:?}"
```

## Passer du poste local à la livraison

Placer les livrables d’industrialisation en dehors de `front/` et de `back/`. Cela comprend les Dockerfiles, les fichiers Compose de la mission, le lanceur de tests commun et les configurations CI/CD et `semantic-release`. Lors de la fabrication des images, les sources des deux starters servent d’entrées en lecture seule.

### Construire les deux images

Depuis la racine, utiliser Docker avec BuildKit. Chaque commande prend pour contexte le seul starter concerné. Le fichier `Dockerfile.dockerignore` placé à côté de chaque Dockerfile limite les fichiers transmis au constructeur.

```bash
docker build -f docker/olympic/Dockerfile -t olympic-games:0.1.3 front/
docker build -f docker/workshop/Dockerfile -t workshop-organizer:0.2.4 back/
```

Le premier build utilise Node 22 et le verrou npm. Nginx sert ensuite le contenu de `dist/olympic-games-starter/browser/` sur le port 80 avec la configuration du starter. Pour vérifier le site, choisir un port libre (ici 8081) et lancer la commande suivante. Ouvrir `http://127.0.0.1:8081` sur ce port et retrouver les cinq pays. Ctrl+C arrête le conteneur. [Dockerfile Angular](docker/olympic/Dockerfile) · [Configuration Nginx](front/nginx/nginx.conf)

```bash
docker run --rm -p 127.0.0.1:8081:80 olympic-games:0.1.3
```

Le second build utilise le wrapper Gradle et un JDK 21 pour générer le WAR. L’image finale l’exécute avec une JRE 21 sur le port 8080 et nécessite une connexion PostgreSQL. Le [Compose Workshop](docker/workshop/docker-compose.yml) démarre cette image avec PostgreSQL. Le [Dockerfile Java](docker/workshop/Dockerfile) utilise Temurin 21 Alpine pour l’exécution locale et la [candidate de la CI](.github/README.md#construire-workshop-sur-alpine-en-ci).

### Inventorier et scanner les images

Depuis la racine, avec Docker et Trivy, exporter la plateforme utilisée en recette. Le premier scan télécharge le catalogue de vulnérabilités et, pour le WAR, l’index Java. Lors de cette recette, les bases occupaient à elles seules 3,4 Gio. Choisir un répertoire temporaire assez grand via `TMPDIR` avant d’exécuter les commandes.

```bash
(
  set -eu
  rapports=$(mktemp -d)
  printf 'Rapports de sécurité dans %s\n' "$rapports"
  for image in olympic-games:0.1.3 workshop-organizer:0.2.4; do
    app=${image%:*}
    docker image save --platform linux/amd64 -o "$rapports/$app.tar" "$image"
    trivy image --cache-dir "$rapports/cache" --disable-telemetry --offline-scan \
      --input "$rapports/$app.tar" --scanners vuln --list-all-pkgs \
      --format json --output "$rapports/$app.trivy.json"
    trivy convert --format cyclonedx --output "$rapports/$app.cdx.json" \
      "$rapports/$app.trivy.json"
  done
  mkdir "$rapports/npm"
  cp front/package.json front/package-lock.json "$rapports/npm/"
  trivy fs --cache-dir "$rapports/cache" --disable-telemetry --offline-scan \
    --scanners vuln --include-dev-deps --format json \
    --output "$rapports/angular-verrou.trivy.json" "$rapports/npm"
)
```

Le rapport du verrou npm couvre également les outils de développement. Pour identifier les paquets envoyés au navigateur, relancer `npm run build -- --stats-json` en copie isolée, relever les modules qui contribuent aux fichiers JavaScript et comparer les empreintes des fichiers avec celles de l’image. Pour Java, rapprocher les chemins du rapport avec les JAR de `WEB-INF/lib` dans le WAR servi. Conserver l’empreinte de l’image, la version de Trivy et la date de ses bases avec les résultats. [Formats SBOM pris en charge par Trivy](https://trivy.dev/docs/latest/supply-chain/sbom/)

### Exécuter les tests en local avec le lanceur commun

Depuis la racine, utiliser Python 3.9 ou ultérieur sous Linux ou macOS. Pour Olympic, installer Chrome ou Chromium et sélectionner Node avec npm. Si le navigateur est installé hors du `PATH`, définir `CHROME_BIN` avec le chemin de son exécutable. Pour Workshop, sélectionner un JDK 21. Le wrapper fourni télécharge Gradle et les tests de services utilisent des repositories simulés.

```bash
mise exec node@22.23.5 -- python3 .github/scripts/tests/run-tests.py front
mise exec java@temurin-21.0.13.1+2.0.LTS -- python3 .github/scripts/tests/run-tests.py back
```

Le [lanceur](.github/scripts/tests/run-tests.py) détecte Angular ou Spring Boot dans le dossier passé en argument, ou dans le dossier courant si on omet cet argument. Il vérifie les outils et travaille sur une copie sous `/tmp`. Pour choisir un autre emplacement, définir `TMPDIR` avec un dossier existant hors du dépôt et du projet testé. Pour Angular, il installe les dépendances du verrou avec `npm ci` puis lance `npm test`. Pour Java, il lance la tâche `test` du wrapper Gradle.

Le lanceur écrit les rapports JUnit XML sous `.artifacts/test-results/`, dans `angular/` ou `spring-boot/` selon la suite. Git ignore ces résultats locaux. Chaque exécution efface les anciens XML de la suite sélectionnée. Une assertion en échec produit un rapport frais et un code de sortie non nul. Une dépendance manquante interrompt le lancement avec un diagnostic. Le code zéro confirme que la commande a réussi et qu’au moins un cas de test figure dans les rapports.

Depuis la racine, exécuter les tests du lanceur.

```bash
python3 -B -m unittest discover -s .github/tests/integration -v
```

La suite Python simule npm et Gradle dans un dépôt temporaire et vérifie les codes de sortie et les fichiers JUnit.

### Vérifier les tests dans GitHub Actions

Sur chaque push et chaque PR, **Tests** exécute les suites Angular et Spring Boot en copie temporaire. En parallèle, **Validation CI** vérifie les workflows, les actions et les outils de livraison. Les images attendent la réussite des deux. [Tests applicatifs](.github/workflows/reusable-tests.yml) · [Validation CI](.github/workflows/ci-validation.yml) · [Commandes locales et arborescence](.github/README.md)

| Job | Commandes de test | Fichiers qui déterminent la clé du cache de dépendances |
| --- | --- | --- |
| `Tests / angular` | `npm ci --include=dev --no-audit --no-fund` puis `npm test` avec Node.js 22 et Chrome | `front/package-lock.json` |
| `Tests / spring-boot` | `bash gradlew --no-daemon --no-build-cache test` avec Temurin 21 | `back/build.gradle`, `back/settings.gradle` et les propriétés du wrapper |
| `Validation CI / Moteur de release` | `npm ci --ignore-scripts --no-audit --no-fund` puis `npm test` avec Node.js 26.15.0 | `.github/scripts/release/package-lock.json` |

Dans **Actions → Tests**, ouvrir une exécution et sélectionner **Summary** pour afficher le graphe du workflow. Dans le groupe **Tests**, cliquer sur **Show all jobs** pour voir le statut de chaque suite.

![Graphe complet du workflow GitHub Actions en mode sombre, des tests Angular et Spring Boot aux contrôles de sécurité, à la publication des images et aux releases.](.github/assets/workflow-ci-66.png)

*[Agrandir le graphe](.github/assets/workflow-ci-66.png) · Lors de [l’exécution nº 66](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/49049939061) du 13 décembre 2026 sur `main` (`7978dde0`), les 5 tests Angular et les 2 tests Spring Boot ont réussi.*

Le [bilan final](.github/workflows/reusable-summary.yml) regroupe les tableaux **Tests**, **Validation de la CI**, **Sécurité**, **Images GHCR** et **Releases sémantiques** dans le résumé de l’exécution. Le premier indique les tests réussis, échoués et ignorés par application. Les erreurs d’exécution d’un test comptent parmi les échecs. Si la suite ne produit aucun rapport exploitable, sa ligne indique « rapport indisponible ».

Pour retrouver le détail d’un test, télécharger l’artefact `junit-<application>-<sha>-<tentative>` de la même exécution. Sur une pull request, le SHA correspond à la fusion de test avec la branche cible. Pour vérifier le cache, retrouver la même clé lors de deux exécutions successives sur la même branche et consulter l’étape de préparation de Node.js ou du JDK. [Artefacts GitHub Actions](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts)

La variable GitHub Actions `CI_TEST_PROJECTS` configure la matrice du [workflow de tests](.github/workflows/reusable-tests.yml). Pour des tests seuls dans un dépôt mono-application, sa valeur peut être `[{"app":"angular","path":"."}]` pour Olympic ou `[{"app":"spring-boot","path":"."}]` pour Workshop. Dans ce dépôt, la matrice cible `front/` et `back/` par défaut.

### Lire les contrôles de sécurité

Les tests applicatifs, la validation de la CI et les analyses de sources démarrent en parallèle. Une nouvelle révision de PR annule celle en cours pour cette PR. Chaque push a sa propre exécution. Après les tests applicatifs et la validation de la CI, le workflow construit les images candidates et exécute leur recette HTTP. **Trivy et SBOM** et **DAST ZAP passif** récupèrent les archives de cette construction par leur identifiant et vérifient les digests. Le job **Autoriser la publication** exige que tous les tests et contrôles obligatoires aient réussi. Une erreur de scanner ou l’absence d’un résultat obligatoire bloque la publication. Le tag d’un commit déjà publié continue de désigner son digest.

| Contrôle | Ce qu’il examine |
| --- | --- |
| CodeQL | Code Java et JavaScript/TypeScript des projets sélectionnés. Chaque analyse utilise un worktree Git temporaire du commit testé et dispose de `security-events: read` pour consulter l’API CodeQL. La politique évalue le rapport SARIF avant son envoi par le job de publication des rapports. |
| OSV-Scanner | Dépendances du verrou npm, du moteur de release et dépendances Java réellement résolues dans `runtimeClasspath` par Gradle dans une copie temporaire. |
| Gitleaks | Historique Git accessible depuis le commit qualifié. Le manifeste historique qui contient uniquement le nom de compte PostgreSQL fait l’objet d’un [faux positif documenté](adr/0005-controler-la-publication-des-images.md). Toute autre détection bloque la publication. Le rapport SARIF partagé indique la règle et l’emplacement des alertes. |
| Trivy, secrets et configuration | Secrets du contenu analysé et erreurs de configuration d’infrastructure. |
| zizmor et actionlint | Sécurité des workflows GitHub Actions et validité de leur configuration. |
| Trivy, images | Paquets des images OCI, inventaire CycloneDX et occurrences élevées et critiques par image. |
| Catalogue KEV de la CISA | CVE dont l’exploitation a été observée, recherchées dans les résultats OSV et les images analysées par Trivy. [Lire le rapport](.github/README.md#vérifier-les-cve-déjà-exploitées) |
| OWASP ZAP | Analyse passive des réponses Olympic et Workshop, y compris les créations, les erreurs HTTP et les cas limites. Les requêtes circulent sur un réseau interne et les écritures utilisent une base éphémère. [Parcours et statuts attendus](.github/config/zap.yaml) |

CodeQL et OSV bloquent à partir d’un score de sécurité de 7/10. Un avis OSV sans score, ou une règle de sécurité CodeQL sans score, demande une revue. Trivy bloque les secrets détectés et les configurations élevées ou critiques. Un diagnostic actionlint, une alerte zizmor élevée ou une alerte ZAP élevée bloque aussi la publication.

PostgreSQL démarre sous l’utilisateur `postgres` dès l’initialisation. Pour réutiliser un volume ou une sauvegarde physique, vérifier que les données appartiennent à cet utilisateur (UID et GID 70 sur cette image) et que le répertoire de données est en mode `0700` ou `0750`. L’entrée du conteneur ne répare plus les fichiers restaurés sous `root`. La recette vérifie le PID et les UID du serveur avant et après publication. [Décision de démarrage](adr/0005-controler-la-publication-des-images.md#exception-de-démarrage-de-postgresql)

Le **Bilan CI** relie chaque contrôle à son job. Les colonnes de gravité des images proviennent des rapports de la tentative qui a fait le scan. Un tiret indique qu’aucun décompte exploitable n’est disponible. Les rapports détaillés sont dans les artefacts du run. Les résultats SARIF compatibles apparaissent dans **Security → Code scanning** lorsque l’événement permet leur envoi. [Politique de qualification](adr/0005-controler-la-publication-des-images.md)

### Qualifier et publier les images sur GHCR

Sur un push ou une pull request, Buildx construit une archive OCI `linux/amd64` pour Olympic et deux pour Workshop, une pour l’API et une pour PostgreSQL. Le runner démarre la candidate dans un projet Compose temporaire. Olympic doit servir le JSON du starter à l’identique. Workshop doit retrouver « Workshop 1 », créer un atelier lié à la notion « Docker » et le relire par son identifiant. La chaîne complète s’appuie sur les deux répertoires de sources, leurs fichiers Docker et les deux historiques de tags. Adapter aussi ces chemins et la sélection des versions avant de réutiliser la livraison dans un dépôt mono-application.

Dans **Bilan CI → Images GHCR**, **Voir le contrôle CI** ouvre le job qui a contrôlé l’image pour cette exécution. Quand sa publication est confirmée, **Voir l’image sur GHCR** ouvre la fiche du paquet avec ses tags et sa commande de téléchargement. Sur une branche de travail ou une pull request, **Voir les versions déjà publiées** ouvre la même fiche si elle est accessible publiquement. Le résultat de la révision en cours figure dans sa propre colonne.

Pour examiner les preuves de qualification, télécharger l’artefact `image-<application>-<sha>-<tentative>`. Le fichier `candidate.json` identifie la version, le commit et le digest du manifeste applicatif. Pour Workshop, `postgres-candidate.json` identifie la base testée dans la même recette. Les fichiers `*.cdx.json` contiennent les SBOM CycloneDX et les fichiers `*.trivy.json` les rapports de vulnérabilités. L’image Olympic embarque hors du répertoire web les manifestes npm des bibliothèques présentes dans les chunks livrés. Le scan Workshop couvre les JAR du WAR, les paquets Alpine de la base et la bibliothèque standard Go intégrée dans `gosu`. Les métadonnées des bases Trivy datent l’analyse.

Le résultat `eligibility.json` compte les alertes élevées et critiques. Une occurrence dans l’une de ces catégories bloque le lot de publication. Un scan incomplet ou une recette HTTP en échec bloque également le transfert. Sur un push qualifié de la branche par défaut, ouvrir le résumé **Publier sur GHCR** pour retrouver le tag `b-<branche>-<sha>` et la référence `ghcr.io/<propriétaire>/<dépôt>/<application>@sha256:…`. GHCR reçoit le paquet `olympic-games` pour Olympic et les paquets `workshop-organizer` et `workshop-postgres` pour Workshop. [Décision et contrôles](adr/0003-qualifier-les-images-avant-publication.md)

Le scan du WAR ne qualifie pas toutes les bibliothèques internes du JavaScript précompilé de Swagger UI ni tous les avis propres à la JRE. Le scan d’exécution Olympic couvre les paquets système et npm livrés au navigateur. Le job OSV-Scanner analyse séparément le verrou npm, y compris les outils de compilation.

La candidate qualifiée est conservée un jour pour le transfert. Après ce délai, une relance complète refait la qualification. Un tag existant avec le même digest peut être réutilisé. Un digest différent sur ce tag suspend la publication. Le job vérifie tous les tags de la candidate avant le premier transfert. En cas d’interruption entre deux copies, une relance réutilise le digest déjà publié et transfère le paquet manquant. Il recharge ensuite les images depuis GHCR par digest et répète la recette HTTP.

### Vérifier une publication et la surveiller

Après la recette des images relues depuis GHCR, **Signer et attester** signe chaque digest avec Cosign et lui associe les attestations de provenance et de SBOM. Le bilan permet de retrouver le résultat de cette étape pour chaque image. Pour vérifier une image, reprendre sa référence complète `ghcr.io/…@sha256:…` dans le job de publication.

```bash
repo=Yann-Erwann/P6-automatisez-tests-release-docker
workflow="$repo/$(bash .github/scripts/security/publication-signer.sh "$COMMIT")"
for predicate in https://slsa.dev/provenance/v1 https://cyclonedx.org/bom; do
  gh attestation verify "oci://$IMAGE" --repo "$repo" --bundle-from-oci --signer-workflow "$workflow" \
    --signer-digest "$COMMIT" --source-digest "$COMMIT" --source-ref refs/heads/main --predicate-type "$predicate"
done
cosign verify --certificate-identity "https://github.com/$workflow@refs/heads/main" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com --certificate-github-workflow-sha "$COMMIT" "$IMAGE"
```

Exécuter ces commandes depuis une copie du dépôt qui contient le commit de publication. Le script retrouve le chemin du signataire dans cette révision. Renseigner `IMAGE` avec la référence par digest et `COMMIT` avec le SHA GitHub complet. Chaque lundi à 05 h 27 UTC, ou sur lancement manuel, le workflow **Réanalyser les images publiées** retrouve les trois images du dernier push réussi sur la branche par défaut et les analyse par digest avec les bases Trivy du jour. Pour chaque digest, il vérifie dans GHCR la signature Cosign et les attestations de provenance SLSA et de SBOM CycloneDX du workflow et du commit de publication. L’identifiant d’image du SBOM signé doit correspondre au digest de configuration du manifeste OCI. Une preuve absente ou invalide, ou une vulnérabilité élevée ou critique, fait échouer la surveillance. Les rapports et les références de publication sont conservés dans les artefacts du run. [Workflow de surveillance](.github/workflows/security-scheduled.yml)

### Produire les releases sémantiques

Dans chaque PR, le job **Moteur de release** calcule les deux versions attendues depuis les derniers tags stables et les Conventional Commits. Si les manifestes diffèrent, le job fournit un fichier `versions.patch` et bloque la fusion. Le correctif porte uniquement sur la version de `front/package.json`, les deux versions du projet dans `front/package-lock.json` et la version de `back/build.gradle`. [Préparer la PR et appliquer le correctif](.github/README.md#synchroniser-les-versions-dans-la-pr)

Sur un push qualifié de la branche par défaut, la CI appelle la livraison dans la même exécution. Pour chaque application, le workflow transmet à la publication la référence de la candidate déjà testée. Workshop reçoit aussi celle de PostgreSQL. [Orchestration de la livraison](.github/workflows/cd.yml)

Le job **Release sémantique** démarre après publication, recette depuis GHCR et attestations. Il installe avec Node.js 26.15.0 les dépendances verrouillées dans `.github/scripts/release/`, contrôle les versions de `semver` et de `@semantic-release/github`, puis vérifie les signatures npm des dépendances installées. [Workflow de release](.github/workflows/reusable-release.yml) · [Manifeste](.github/scripts/release/package.json) · [Lockfile](.github/scripts/release/package-lock.json)

1. **Contrôler la reprise de la release avec semver** sélectionne le dernier tag de l’application avec `semver.rcompare`. Si le dernier tag appartient au commit courant ou à un de ses ancêtres, l’étape vérifie le changelog, les manifestes, les SBOM et les digests associés aux tags GHCR de cette release. Un tag sur un commit descendant marque l’exécution comme dépassée. Un tag sur un historique divergent ou une release incomplète bloque le job. [Contrôles de reprise](.github/scripts/release/release-evidence.mjs)
2. **Publier la release avec @semantic-release/github** appelle directement `@semantic-release/core`. Le YAML déclare la branche, le format du tag et les plugins. Le plugin applicatif filtre les commits par chemins, prépare les fichiers de la release et applique aux images qualifiées le tag de version. Le plugin GitHub `12.0.11` publie ensuite la release et joint les fichiers. [Plugin applicatif](.github/scripts/release/release-plugin.mjs) · [Workflow de release](.github/workflows/reusable-release.yml)

Les tags `olympic-v<version>` couvrent `front/` et `docker/olympic/`. Les tags `workshop-v<version>` couvrent `back/` et `docker/workshop/`. Le moteur utilise `semver` pour incrémenter chaque version au niveau indiqué par les Conventional Commits. Une fonctionnalité (`feat`) entraîne une version mineure, un correctif (`fix` ou `perf`) une version corrective et un changement incompatible (`BREAKING CHANGE`) une version majeure. Chaque application a commencé à `1.0.0`. La vérification actuelle exige un historique complet avec les tags stables des deux applications.

Avant de créer un tag, le plugin vérifie que le SHA à taguer est celui du build qualifié et que ses manifestes portent la version calculée. Les nouvelles releases joignent les fichiers de ce commit à l’octet près, avec le changelog, les SBOM CycloneDX et `release-metadata.json`. Les quatre releases historiques `1.0.0` et `1.0.1` conservent leurs copies de livraison et leurs tags d’origine. [Décision de version](adr/0006-versionner-independamment-les-applications.md)

Le tag GHCR correspondant pointe sur le digest qualifié. Workshop applique le même tag à l’API et à PostgreSQL. Une collision avec un tag d’image qui désigne un autre digest bloque la release. Les noms d’images des Compose locaux restent des alias de développement.

Depuis la racine, ces commandes exécutent la suite du moteur de release avec des dépôts Git temporaires. Node.js 26.15.0 sert à cet outillage et Node.js 22.23.5 au développement Angular. [Tests unitaires du plugin](.github/tests/unit/release-plugin.test.mjs) · [Tests d’intégration de la release](.github/tests/integration/release.test.mjs)

```bash
cd .github/scripts/release
mise exec node@26.15.0 -- npm ci --ignore-scripts --no-audit --no-fund
mise exec node@26.15.0 -- npm audit signatures
P6_GIT_INTEGRATION=true mise exec node@26.15.0 -- npm test
```

Pour vérifier une publication, rapprocher le commit et les fichiers de la GitHub Release des rapports de qualification, puis relire chaque tag de version dans GHCR pour contrôler son digest. Le livrable final reste un TXT ou PDF donnant accès aux deux applications industrialisées.

Pour préparer une contribution, consulter les règles de protection du starter et les conventions de branche et de commit. [Conventions de contribution](CONTRIBUTING.md)
