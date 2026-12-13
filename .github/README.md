# Olympic et Workshop · CI/CD

Ce dépôt industrialise Olympic Participation Tracker (Angular et Nginx) et Workshop Organizer (Spring Boot et PostgreSQL). Pour démarrer les applications avec Docker, exécuter leurs tests ou contrôler une image sur GHCR, consulter le [guide du projet](../README.md).

![Graphe complet du workflow GitHub Actions en mode sombre, des tests Angular et Spring Boot aux contrôles de sécurité, à la publication des images et aux releases.](assets/workflow-ci-66.png)

*[Agrandir le graphe](assets/workflow-ci-66.png) · Les 34 jobs de [l’exécution nº 66](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/49049939061) ont réussi le 13 décembre 2026 sur `main` (commit `7978dde0`).*

## Organisation de `.github/`

| Répertoire | Contenu |
| --- | --- |
| [workflows/](workflows/) | Déclenchement de la CI, validation de la CI, livraison et workflows réutilisables. |
| [actions/](actions/) | Préparation de [Java](actions/setup-java/), de [Node.js](actions/setup-node/) et de [Docker](actions/setup-docker/), construction et contrôles partagés. |
| [scripts/](scripts/) | [Construction](scripts/build/), [lanceur de tests](scripts/tests/), [sécurité](scripts/security/) et [release](scripts/release/). |
| [tests/](tests/) | [Tests unitaires](tests/unit/), [intégration](tests/integration/), [données de test](tests/fixtures/) et [événements GitHub](tests/events/). |
| [config/](config/) | Politiques et paramètres de [zizmor](config/zizmor.yml), [Gitleaks](config/gitleaks.toml), [Trivy](config/trivy.yaml), [ZAP passif](config/zap.yaml) et [actionlint](config/actionlint.yaml). |

## Où modifier la CI

| Besoin | Où intervenir |
| --- | --- |
| Déclencher le pipeline ou modifier le contrôle **Autoriser la publication** | [ci.yml](workflows/ci.yml) |
| Valider le pipeline lui-même | [ci-validation.yml](workflows/ci-validation.yml) · [Configuration d’actionlint](actionlint.yaml) |
| Exécuter les tests applicatifs et qualifier les images | [Tests et JUnit](workflows/reusable-tests.yml) · [Construction et recette](workflows/reusable-container.yml) · [Actions composites](actions/) |
| Modifier un contrôle ou ses paramètres | [Analyses des sources](workflows/reusable-security.yml) · [DAST passif](workflows/reusable-dast.yml) · [Envoi des rapports](workflows/reusable-security-reports.yml) · [Surcharges Compose DAST et configuration Trivy](config/) |
| Livrer les candidates qualifiées | [Distribution par application](workflows/cd.yml) · [Publication GHCR, attestations et release](workflows/reusable-release.yml) |
| Suivre ce qui a été livré | [Bilan de l’exécution](workflows/reusable-summary.yml) · [Réanalyse périodique des images publiées](workflows/security-scheduled.yml) |

Les suites Angular et Spring Boot se trouvent dans `front/` et `back/`. Le lanceur commun les exécute et collecte leurs rapports JUnit. Les tests de la CI elle-même sont regroupés sous `tests/`. Les cas unitaires couvrent notamment les règles Trivy et le plugin de release. Les cas d’intégration exercent le lanceur, les conditions de publication et la transmission des candidates. Les jeux de données SARIF et les événements GitHub simulés ont chacun leur répertoire. [Lanceur commun](scripts/tests/run-tests.py) · [Tests unitaires](tests/unit/) · [Tests d’intégration](tests/integration/) · [Échantillons SARIF](tests/fixtures/) · [Événements](tests/events/)

Le workflow `reusable-container.yml` appelle `reusable-build.yml` pour construire les candidates et vérifier leur démarrage. Il transmet ensuite les mêmes archives aux contrôles Trivy et ZAP. Après le contrôle obligatoire, la livraison appelle `reusable-release.yml` pour publier et signer les digests. Le workflow planifié vérifie les images du dernier push réussi sur la branche par défaut. Il retrouve le signataire dans le commit livré. [Construction des candidates](workflows/reusable-build.yml) · [Publication](workflows/reusable-release.yml) · [Sélection du signataire](scripts/security/publication-signer.sh)

## Construire Workshop sur Alpine en CI

Pour Workshop, [build-candidate.sh](scripts/build/build-candidate.sh) utilise le [Dockerfile de l’API](../docker/workshop/Dockerfile) avec les mêmes exclusions que Compose. Le premier étage compile le WAR avec le JDK Temurin 21. Le second le copie dans une JRE Temurin 21 Alpine identifiée par son empreinte. Il met à jour les paquets Alpine, installe `curl` pour la sonde HTTP et démarre Java sous `10001:10001`.

Pour contrôler le résultat de la CI, ouvrir `spring-boot.trivy.json` dans l’artefact `image-spring-boot-…`. Le [job de qualification](workflows/reusable-container.yml) exige qu’Alpine et le paquet `curl` figurent dans le rapport de l’API. Le [scan](actions/scan-image/action.yml) vérifie aussi la présence des JAR dans le WAR. La recette HTTP doit créer et relire un atelier avec PostgreSQL. [Décision et limites](../adr/0003-qualifier-les-images-avant-publication.md#image-dexécution-workshop-en-ci)

Après le chargement dans Docker, le build et la recette ZAP [contrôlent l’empreinte de configuration](scripts/build/check-loaded-image.sh). Si le moteur renvoie une autre empreinte dans `.Id`, le script lit la référence de configuration de l’unique image `linux/amd64` exportée par Docker. Une référence absente, ambiguë ou différente bloque le job.

## Synchroniser les versions dans la PR

Le job **Moteur de release** vérifie les PR et les push sur la branche par défaut. Le [calcul des versions](scripts/release/sync-versions.mjs) relit les objets Git de `HEAD` avec l’historique complet et les tags. Il applique à chaque application le même analyseur de commits que la publication. Une application sans changement publiable garde sa version stable.

En cas d’écart, télécharger l’artefact `versions-<SHA>-<tentative>` de la PR et extraire `versions.patch`. Examiner le diff et vérifier qu’il concerne exclusivement les champs de version des trois manifestes autorisés. Depuis la racine de la branche de travail, utiliser le chemin du fichier extrait.

```bash
git apply --stat /chemin/versions.patch
git apply --check /chemin/versions.patch
git apply /chemin/versions.patch
git diff -- front/package.json front/package-lock.json back/build.gradle
```

Le même correctif peut être produit localement depuis un clone complet contenant les tags des deux applications. Après l’installation des [dépendances de release](../README.md#produire-les-releases-sémantiques), exécuter depuis la racine du dépôt. Le calcul porte sur les commits de la branche. En cas de succès, un fichier vide indique que les versions correspondent. Si les tags sont absents de la copie de travail, utiliser l’artefact de la PR.

```bash
correctif=$(mktemp -d)/versions.patch
mise exec node@26.15.0 -- node .github/scripts/release/sync-versions.mjs > "$correctif" &&
  printf 'Correctif disponible dans %s\n' "$correctif"
```

Inclure le correctif dans la PR. Pour un commit limité à cet alignement, utiliser par exemple `chore(release): synchronize application versions`. Avant le commit, le [contrôle d’intégrité](scripts/release/check-starters.mjs) compare l’index aux starters de référence selon les [conventions](../CONTRIBUTING.md#périmètre-et-exigences). La CI vérifie ensuite le nouveau SHA. Si la branche cible a avancé, actualiser la PR et recalculer les versions.

Le message de fusion peut changer le résultat de l’analyse. Conserver le niveau de changement des commits applicatifs et éviter d’introduire un `fix` ou un `feat` dans une fusion purement technique. Le [plugin](scripts/release/release-plugin.mjs) contrôle le SHA et les versions avant la création du tag. En cas d’écart sur la branche principale, intégrer le correctif par une nouvelle PR. Les tags publiés restent intacts.

## Revue des changements

Dependabot vérifie chaque semaine les références aux actions dans les workflows et dans les actions composites locales. Il propose les versions ordinaires au moins sept jours après leur publication. Ce délai concerne uniquement les montées de version. [Configuration Dependabot](dependabot.yml) · [Délai et mises à jour de sécurité](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#cooldown)

Une fois `CODEOWNERS` présent sur la branche cible, GitHub peut demander une revue à `@Yann-Erwann` pour les PR qui touchent `.github/`. La règle de `main` exige le contrôle **Autoriser la publication** et fixe le nombre d’approbations humaines obligatoires à zéro. Le modèle de PR invite l’auteur à préciser les contrôles exécutés et le point à relire. [CODEOWNERS](CODEOWNERS) · [Modèle de PR](pull_request_template.md) · [Règle de main](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/rules/29189663)

## Vérifier la couverture HTTP de ZAP

L’artefact `dast-<application>-<sha>-<tentative>` contient le parcours attendu (`expected.json`), le trafic relevé par ZAP (`requests.json`) et ses alertes (`alerts.json`). Comparer la méthode, l’URL, le statut HTTP et la taille du corps de requête en octets. Un échange manquant ou différent empêche le job de déclarer l’analyse complète. [Parcours de recette](config/zap.yaml) · [Contrôle des résultats](scripts/security/zap-passive.sh)

Pour Olympic, la recette lit le site et ses données, demande un fichier absent et exerce la limite du corps de requête. À 1 Mio, le fichier statique refuse la méthode POST (405). Un octet de plus déclenche le refus de taille (413). [Limite Nginx](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size)

Pour Workshop, ZAP observe les cinq opérations du contrat sur PostgreSQL éphémère, dont la relecture de l’atelier à partir de l’identifiant retourné par le POST. La recette vérifie aussi le corps obligatoire, le type de contenu et la conversion des paramètres, y compris à la borne supérieure de l’entier 32 bits. Le plafond global du corps JSON, les délais, les ressources et HTTPS restent à qualifier sur la cible d’exploitation pour PROD-003. [Contrat HTTP de recette](../docker/workshop/openapi.yaml)

## Vérifier les CVE déjà exploitées

Le [contrôle KEV](scripts/security/kev.py) compare les identifiants des rapports OSV et Trivy au [catalogue de la CISA](https://www.cisa.gov/known-exploited-vulnerabilities-catalog). Toute correspondance bloque la publication, même pour une gravité faible. La surveillance réutilise le contrôle des images et échoue en cas de correspondance. Les seuils de gravité et les rapports SARIF restent en place.

Dans les artefacts OSV, des images et de surveillance, ouvrir `kev.json`. Chaque rapport indique les CVE distinctes, les correspondances dans `matches` et le nombre de résultats sans identifiant CVE dans `withoutCve`. Le bilan des images compte les CVE du KEV par image. Une CVE élevée peut figurer dans les deux colonnes. Si OSV bloque déjà sur le score, consulter d’abord `policy.json`.

Pour rejouer la comparaison depuis la racine sur les fichiers extraits d’un artefact Workshop, utiliser Python 3.9 ou ultérieur.

```bash
python3 .github/scripts/security/kev.py /chemin/spring-boot.trivy.json /chemin/postgres.trivy.json
python3 .github/scripts/security/kev.py --catalog /chemin/catalogue.json /chemin/osv.sarif
```

Le script produit du JSON. Les actions [source-policy](actions/source-policy/action.yml) et [scan-image](actions/scan-image/action.yml) appliquent le blocage. Sans `--catalog`, le script télécharge le catalogue et, en cas d’erreur, essaie son [miroir officiel](https://github.com/cisagov/kev-data). Si des CVE sont présentes et qu’aucun catalogue valide ne peut être lu, le job échoue. Sans CVE, le script évite tout téléchargement et met `catalog` à `null`.

Pour examiner une correspondance, retrouver le paquet, sa version, le digest et l’usage du composant. Un résultat vide laisse à vérifier les avis sans CVE, les failles non répertoriées et les conditions réelles d’exposition. [Décision de qualification](../adr/0005-controler-la-publication-des-images.md#vulnérabilités-dont-lexploitation-est-connue)

## Lire le résultat de Gitleaks

Le job **Gitleaks** analyse l’historique accessible depuis le commit testé. Un seul faux positif est reconnu, à la ligne 3 de `back/k8s/secret.yaml` pour la règle `kubernetes-secret-yaml`. Le commit d’origine (`85ca57ab` sur GitHub, `00ebc3a` en local) contient uniquement le nom de compte `postgres` dans la clé `data.username`. Toute autre détection fait échouer le contrôle obligatoire. Pour examiner un échec, ouvrir le rapport SARIF expurgé du job et relever la règle et l’emplacement. [Décision de qualification](../adr/0005-controler-la-publication-des-images.md) · [Contrôle des sources](workflows/reusable-security.yml)

## Contrôles locaux

Les appels internes utilisent [la syntaxe GitHub `$/`](https://github.blog/changelog/2026-07-30-reference-same-repository-actions-with-self-repository-syntax/). Chaque action et workflow réutilisable est chargé au commit du workflow appelant. Les étapes de checkout restent nécessaires aux commandes qui lisent le dépôt. Utiliser un runner GitHub Actions 2.336.0 ou plus récent.

Installer [kjanat/actionlint 1.17.1](https://github.com/kjanat/actionlint/releases/tag/v1.17.1) pour reproduire le contrôle des références internes. Le [script d’installation](actions/source-tool/action.yml) fixe l’empreinte de l’archive Linux et le [workflow de validation](workflows/ci-validation.yml) vérifie celle du modèle SARIF. Le [test des appels](tests/integration/delivery.bats) vérifie aussi la présence des fichiers ciblés.

Exécuter les commandes depuis la racine du dépôt. Pour reproduire la CI, lancer zizmor dans une copie sans dépendances installées sous `.github/`. Sinon, le scanner peut aussi analyser les workflows contenus dans `node_modules/`. Dans le pipeline principal, **Validation CI** regroupe les contrôles du YAML, du shell, des règles de publication et de l’outillage. Sa conclusion contribue au verdict **Autoriser la publication**. [Dépendances du contrôle obligatoire](workflows/ci.yml)

| Outil | Ce qu’il permet de vérifier dans ce projet |
| --- | --- |
| actionlint | Validité des expressions GitHub Actions, dépendances entre jobs et appels de workflows réutilisables. |
| zizmor | Sécurité des workflows et actions composites, notamment leurs permissions et l’utilisation du contexte GitHub. |
| ShellCheck | Erreurs de shell dans les commandes Bash des workflows, les actions composites et les suites Bats. |
| Bats | Comportement des contrôles de CI dans les suites unitaires et d’intégration. Les essais locaux utilisent Bash, jq, yq v4 de Mike Farah et Node.js 22.23.5. |
| act | Graphe des jobs pour un événement donné et exécution locale ciblée du lanceur Python. |

```bash
actionlint -shellcheck shellcheck .github/workflows/*.yml
zizmor --config .github/config/zizmor.yml --offline --strict-collection .github
python3 -B -m unittest discover -s .github/tests/integration -v
```

Pour exécuter Bats, installer le moteur d’expressions dans un dossier temporaire. Les tests lisent les conditions du YAML et les évaluent sur les événements avec la bibliothèque GitHub `@actions/expressions@0.3.62`. En CI, le job vérifie l’empreinte de l’archive avant de la charger. [Tests des événements](tests/integration/events.bats) · [Bibliothèque d’expressions GitHub Actions](https://github.com/actions/languageservices/tree/main/expressions)

```bash
(
  set -e
  outils=$(mktemp -d)
  trap 'rm -rf -- "$outils"' EXIT
  mise exec node@22.23.5 -- npm install --prefix "$outils" --ignore-scripts --no-audit --no-fund @actions/expressions@0.3.62
  export P6_EXPRESSIONS_MODULE="$outils/node_modules/@actions/expressions/dist/index.js"
  mise exec node@22.23.5 -- bats .github/tests/unit .github/tests/integration
)
```

Pour vérifier le script de construction d’une image, exécuter ShellCheck depuis la racine. Le job **ShellCheck** examine également les étapes Bash des actions composites.

```bash
shellcheck .github/scripts/build/build-candidate.sh
```

Le contrôle local zizmor est hors ligne. La configuration hébergée et sa politique de sévérité figurent dans le workflow de validation. Les tests Node du moteur utilisent Node.js 26.15.0 et un historique Git temporaire. [Workflow de validation](workflows/ci-validation.yml) · [Exécuter les tests du moteur de release](../README.md#produire-les-releases-sémantiques)

## Examiner le graphe et exécuter un job avec act

Les trois fichiers JSON décrivent une PR interne vers `main`, un push sur `main` et la création du tag `olympic-v1.2.3`. La liste s’obtient sans démon Docker ni jeton. L’option `-W` cible le workflow du projet et `-e` fournit l’événement. [Événements de test](tests/events/) · [Utilisation d’act](https://nektosact.com/usage/)

```bash
act workflow_call --list -W .github/workflows/ci-validation.yml
act pull_request --list -W .github/workflows/ci.yml -e .github/tests/events/pull-request.json
act push --list -W .github/workflows/ci.yml -e .github/tests/events/push-main.json
act push --list -W .github/workflows/ci.yml -e .github/tests/events/push-tag.json
```

`--list` affiche le graphe statique. Le job de release y apparaît aussi pour une PR et un tag. Les tests Bats vérifient la condition qui réserve la publication au push sur la branche par défaut.

Pour exécuter réellement **Lanceur Python** sur un poste Linux, utiliser une copie de travail de confiance avec Python 3 disponible. La correspondance `-self-hosted` exécute les étapes sur le poste. Le lanceur utilise des projets et des outils temporaires pour ses tests. [Job testé](workflows/ci-validation.yml) · [Runners d’act](https://nektosact.com/usage/runners.html)

```bash
act workflow_call -W .github/workflows/ci-validation.yml -j launcher \
  -P ubuntu-24.04=-self-hosted --no-cache-server --action-offline-mode --pull=false \
  --env-file /dev/null --secret-file /dev/null --var-file /dev/null
```

La sortie attendue comprend `Ran 10 tests`, puis `OK` et `Job succeeded`. Ce job est exécutable sans démon Docker. Les jobs de construction et de recette des images nécessitent Docker. Le contexte GitHub, les permissions et la concurrence diffèrent des runners hébergés. L’émission du jeton OIDC, les attestations GHCR, l’import SARIF dans GitHub Code Scanning et l’application du contrôle obligatoire par la protection de branche se vérifient sur GitHub. [Limites documentées d’act](https://nektosact.com/not_supported.html)
