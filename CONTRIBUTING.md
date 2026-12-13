# Contribuer au projet

Ces conventions encadrent les contributions au dépôt. Vérifier le socle demandé
et l’état réel dans les manifestes, configurations et README concernés avant
de choisir une commande ou une API. Le README racine présente les deux applications à industrialiser.
Le cadrage détaillé est conservé localement hors du dépôt GitHub.
Ces conventions n’imposent aucun hook ni réécriture de l’historique.

## Périmètre et exigences

Les deux starters du projet, `front/` (Angular) et `back/` (Spring Boot), sont
en lecture seule. Cette règle couvre l’arborescence entière, y compris les
tests, les données olympiques, les manifestes, les fichiers Docker ou Compose
fournis et la documentation. Toute création, modification, suppression ou
déplacement dans ces dossiers exige une autorisation explicite. La même
protection couvre les transformations du jeu de données servi.

Les autorisations du 12 décembre 2026 couvrent la révision des deux README
des starters, l’alignement sur `1.0.1` et les prochaines synchronisations via
les PR pour les quatre champs de version décrits ci-dessous.
[Préparation du correctif de version](.github/README.md#synchroniser-les-versions-dans-la-pr)

Placer les livrables d’industrialisation en dehors des deux dossiers. Exécuter
npm, Gradle et la préparation des versions sur des copies isolées hors du dépôt
ou dans l’image en construction. Monter les sources originales en lecture
seule si un conteneur doit les lire.

Depuis la racine, vérifier avant chaque commit l’intégrité des starters dans
l’index et la copie de travail. Utiliser Node.js 22 avec `mise`. Ce contrôle
ne requiert aucune installation npm.

```bash
mise exec node@22.23.5 -- node .github/scripts/release/check-starters.mjs
```

Le [contrôle](.github/scripts/release/check-starters.mjs) vérifie les empreintes
SHA-256 des deux README et des trois Deployments Kubernetes approuvés le
13 décembre 2026 pour les ressources et les droits des conteneurs. Les Services
et le Secret fournis conservent leur contenu d’origine. Dans les manifestes, seuls
les changements de version stable `x.y.z` sont autorisés pour la livraison.
Pour Olympic, la version de `front/package.json` doit correspondre aux champs
`version` et `packages[""].version` de `front/package-lock.json`. Workshop
conserve sa propre version dans `back/build.gradle`. Comparer les versions
affichées aux versions attendues pour chaque application.

Le contrôle compare le build Gradle à la référence Git et les deux fichiers
npm aux empreintes approuvées le 13 décembre 2026 après le passage à
`karma-maintained`. Seuls les champs de version applicative sont neutralisés
pour le calcul de ces empreintes. Il refuse toute autre différence
indexée, y compris les changements de mode, ainsi que les modifications non
indexées et les fichiers non suivis hors exclusions Git dans les starters.

La référence du 12 décembre 2026 conserve les manifestes npm et le tsconfig
d’Olympic pour Angular 22, le build et le wrapper Gradle ainsi que les deux
adaptations de tests à Mockito pour Spring Boot 4. Elle inclut aussi le
durcissement des trois Deployments Kubernetes fournis.

Par rapport au 10 décembre, les neuf fichiers autorisés de Workshop dans
cette référence couvrent la génération OpenAPI dans `build.gradle`, les deux contrôleurs, les deux
services, les deux interfaces Spring Data et le nettoyage des imports de
`JavaBasicAppApplicationTests` et `WorkshopServiceTest`. Les autres fichiers
des starters sont inchangés. Le script utilise la même révision dans les
deux formats Git du projet, `f1e87304f0544099043eee6318c69cc40c7ad1aa`
(SHA-1) et `05875b22f88c018c4b9b89c2441611d2895793dd9f30bdb82fa321e6569967e7`
(SHA-256). Les caches et les sources ignorées de
`back/src/main/java-generated/` échappent à ce contrôle, d’où les builds
en copie.

Conserver les données, volumes et fichiers d’environnement existants. Le lanceur
`run-tests.py` est commun aux deux applications. Placer les scripts exécutés
par la CI dans `.github/scripts/`, classés par responsabilité dans `build/`,
`tests/`, `security/` et `release/`. Documenter leurs commandes dans le
[guide CI](.github/README.md). Garder les secrets,
les dépendances installées et les résultats de build et de test hors de Git.

Pour une exigence durable nouvelle ou modifiée, demander le registre local au
responsable du projet, puis mettre à jour son identifiant, son critère
d’acceptation et son mode de vérification. Citer l’identifiant dans la PR.
Distinguer demandé, implémenté, testé et restant à faire. Relier les résultats
automatiques et les vérifications humaines aux exigences de la contribution.

Une CI vérifie ses seuls contrôles programmés, pas toutes les instructions en
langage naturel.

Lorsqu’une PR introduit ou remplace un choix d’architecture, relier la décision
à son exigence et à sa preuve dans le [registre des ADR](adr/README.md).

## Commits

Utiliser uniquement un titre en anglais, sans corps, sous la forme :

```text
type(scope): describe the resulting change
```

| Type | Usage |
| --- | --- |
| `feat` | Nouvelle fonctionnalité. |
| `fix` | Correction d’un défaut. |
| `refactor` | Restructuration préservant le comportement attendu. |
| `perf` | Amélioration dont le bénéfice est mesuré. |
| `test` | Infrastructure de tests ou couverture transversale. |
| `ci` | Vérifications et publication automatisées. |
| `docs` | Documentation. |
| `build` | Dépendances et configuration de construction. |
| `style` | Présentation du code sans changement fonctionnel. |
| `chore` | Maintenance ne relevant pas des types précédents. |

Le scope désigne une responsabilité : par exemple `project`, `git`, `testing`,
`http`, `security`, `database`, `docker`, ou une fonctionnalité réelle du dépôt.
Un scope supplémentaire doit être compréhensible et expliqué dans la PR lorsque
son sens n’est pas évident. Ne pas importer les domaines métier d’un autre projet.

```text
fix(testing): propagate the test runner exit code
ci(docker): tag application images with the commit SHA
docs(project): document local startup requirements
```

Les commits utilisent uniquement l’identité Git actuelle de l’utilisateur,
`Yann-Erwann Le Calvez <flashhy@hotmail.com>`, pour l’auteur et le committer.
Ne pas ajouter de co-auteur, de signature d’agent ou d’identité de bot. Vérifier
l’identité effective avant chaque commit et signaler tout écart avant création.

## Atomicité et validation avant chaque commit

Définir le découpage avant de préparer l’index. Un commit couvre une responsabilité
cohérente et laisse le projet compilable. Conserver ensemble l’implémentation,
les tests pertinents et les adaptations indispensables, respecter les dépendances.
Séparer nettoyage, typage, migration de dépendances et corrections fonctionnelles
indépendantes. Un découpage global par dossier ou langage ne suffit pas.

Avant chaque commit demandé :

1. Examiner `git status --short`, le diff et les fichiers non suivis retenus.
   Respecter le périmètre demandé et signaler les dépendances nécessaires
   laissées hors commit.
2. Exécuter les contrôles adaptés à la responsabilité et au risque. Vérifier les
   commandes dans les manifestes actuels, puis relever résultats et limites.
3. Indexer uniquement les fichiers ou hunks concernés. Examiner le diff réellement
   indexé avec `git diff --cached` et `git diff --cached --check`, vérifier le
   périmètre, les secrets et les fichiers générés.
4. Vérifier l’auteur et le committer :

   ```bash
   git var GIT_AUTHOR_IDENT
   git var GIT_COMMITTER_IDENT
   ```

5. Créer le commit avec un titre conforme, sans corps ni co-auteur.

Ne pas prétendre rendre atomique un historique déjà créé par une série de
correctifs. Aucun amend, rebase ou force-push sans instruction explicite.

## Commandes de vérification

Vérifier les commandes dans les manifestes actuels et le README racine.
Le backend applicatif est dans `back/`, le frontend fourni dans `front/`.
Le guide de vérification détaillé est conservé localement.

Pour Docker, vérifier que Nginx sert les données olympiques et que l’API peut
lire les ateliers dans PostgreSQL. Pour le lanceur commun, vérifier le code de
sortie et les rapports JUnit XML des deux applications. Pour une release, relier
le tag de l’image, la version du manifeste et le commit testé.
Pour une documentation seule, contrôler les liens, les commandes, les dossiers
d’exécution et le diff.

## Issues, branches, PR et publication

Lorsqu’une issue GitHub existe, employer son vrai numéro :
`<type>/<issue-number>-<short-description>`. Sans issue distante, utiliser
`<type>/<short-description>`. Un identifiant de plan local ne constitue pas un
numéro d’issue GitHub, ne pas ajouter de référence fictive.

Décrire le problème, le comportement obtenu, le périmètre et les éventuelles
évolutions de contrat. Indiquer les exigences concernées, prérequis, validations
réellement exécutées et critères restant ouverts. `Refs #<numéro>` convient à une
contribution partielle, `Closes #<numéro>` à celle qui satisfait les critères.
Employer le modèle de PR s’il existe, sans inventer un modèle absent.

Pour un transfert de commit, vérifier ses dépendances sur la cible, les conflits
et les équivalents existants. Un commit atomique peut dépendre d’un autre, son
transfert isolé n’est pas garanti. Après résolution des conflits, relire le résultat
et exécuter les contrôles adaptés sur la cible.

Avant une publication demandée, vérifier branche cible, état des vérifications
et règles de fusion réellement actives. La présence d’un fichier de workflow ou
d’une configuration de protection dans le dépôt ne démontre pas son activation.
