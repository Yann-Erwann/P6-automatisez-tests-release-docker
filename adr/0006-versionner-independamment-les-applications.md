# ADR-0006 · Versionner indépendamment les deux applications

| Statut | Date | Exigences |
| --- | --- | --- |
| Implémentée localement, première exécution GitHub à vérifier | 2026-12-10 | REL-001, REL-002, LIV-001, PROD-006 |

## Contexte et options

Olympic et Workshop sont deux applications indépendantes réunies dans le même dépôt. Leurs manifestes fournis déclarent respectivement `0.1.3` et `0.2.4`, mais le dépôt GitHub ne possède encore aucun tag ni aucune release. Une version commune simplifierait une livraison groupée, au prix d’une montée de version d’une application inchangée. Deux historiques indépendants permettent au contraire de livrer chaque application uniquement lorsqu’un commit publiable touche ses sources ou sa recette Docker.

Les starters `front/` et `back/` sont protégés. Modifier puis committer leurs manifestes depuis le workflow enfreindrait cette règle et introduirait un nouveau commit de version après le commit testé. Produire une copie de packaging versionnée préserve les originaux, mais cette preuve ne satisfait pas un évaluateur qui exigerait que le manifeste du tag Git porte lui-même la version.

`semantic-release` ne permet pas de choisir une première version `0.x` sans tag historique. Créer rétroactivement des tags `olympic-v0.1.3` et `workshop-v0.2.4` demanderait de choisir arbitrairement un commit de référence et de modifier GitHub avant l’activation du workflow. Les versions des starters restent donc des informations techniques antérieures à la première release automatisée.

## Décision et conséquences

Le dépôt utilise le moteur composable officiel `@semantic-release/core` 1.0.0 avec Node.js 26.15.0 et le plugin GitHub proposé par la mission, `@semantic-release/github` 12.0.11. Cette composition explicite évite d’installer le profil npm inutilisé du paquet enveloppe `semantic-release`, dont le graphe contient des dépendances vulnérables. La première release automatisée de chaque application est `1.0.0`. Les versions suivantes suivent SemVer 2.0.0 à partir des Conventional Commits : `fix` et `perf` produisent un correctif, `feat` une version mineure et `BREAKING CHANGE` une version majeure. Les commits `ci`, `docs`, `test`, `build` et `chore` ne déclenchent pas seuls une version.

Deux exécutions indépendantes utilisent les tags Git `olympic-v<version>` et `workshop-v<version>`. Un plugin local attribue les commits par chemins : `front/` et `docker/olympic/` pour Olympic, `back/` et `docker/workshop/` pour Workshop. Un commit touchant les deux périmètres peut déclencher les deux releases. Les changements purement documentaires ou d’outillage ne changent aucune version applicative.

La release s’exécute automatiquement sur un push qualifié de la branche par défaut, après publication, recette depuis GHCR, signature et attestations. Elle ne reconstruit pas l’image. Elle applique le tag GHCR `<version>` au digest déjà qualifié et refuse d’écraser un tag qui désigne un autre manifeste. Workshop applique la même version à `workshop-organizer` et à l’image PostgreSQL testée avec l’API.

Le hook `prepare` génère sous le dossier temporaire du runner une copie de `package.json` et `package-lock.json`, ou de `build.gradle`, portant la version calculée. Après la création du tag Git, le hook `publish` applique les tags GHCR et marque le plan de promotion comme publié. Le plugin GitHub joint ensuite à la release les manifestes, le changelog, les SBOM CycloneDX et un fichier de métadonnées reliant application, version, tag Git, commit et digests d’images. Aucun fichier de `front/` ou `back/` n’est écrit. Le verrou npm de l’outillage est analysé par OSV comme les autres dépendances de construction.

Les jobs de deux révisions sont sérialisés par application. Si un tag plus récent descend du commit courant, l’ancienne exécution est déclarée remplacée et ne publie pas de version ; un tag situé sur une histoire divergente bloque au contraire le job. Une relance réutilise un tag d’image qui pointe déjà vers le bon digest. Avant d’accepter une release existante ou d’en calculer une nouvelle, le lanceur vérifie son état, ses actifs obligatoires, leurs versions et empreintes, puis les tags GHCR. Si semantic-release a poussé le tag Git mais que la création de la GitHub Release a échoué, ou si ses actifs sont partiels, la reprise automatique s’arrête et demande de rapprocher le tag, les digests et l’état GitHub avant toute correction manuelle.

## Vérification

- Installer les dépendances verrouillées avec Node.js 26.15.0, vérifier leurs signatures puis exécuter `npm test` dans `release/`. Les tests couvrent l’attribution des commits simples et de merge, les copies versionnées, l’invariance des starters, l’idempotence du retag, le refus d’une collision et le rejet d’une release partielle.
- Le 10 décembre 2026, `npm audit` a trouvé zéro vulnérabilité dans les 202 dépendances verrouillées, les 202 signatures de registre ont été vérifiées et OSV-Scanner 2.7.1 n’a trouvé aucun avis dans les 197 paquets qu’il reconnaît. Les onze tests locaux ont réussi avec le runtime exact.
- Sur la première exécution qualifiée de `main`, retrouver les releases `olympic-v1.0.0` et `workshop-v1.0.0`. Comparer leur commit, leur changelog et leurs actifs avec les rapports de la même exécution.
- Pour chaque image, comparer le manifeste obtenu par le tag `1.0.0` avec le digest de qualification. Vérifier `package.json`, les deux champs de `package-lock.json` et `build.gradle` dans les actifs publiés.
- L’implémentation locale ne prouve ni la création des releases GitHub ni le retag GHCR. Conserver `REL-001` et `REL-002` en attente jusqu’à la réussite de ce parcours hébergé. [Workflow](../.github/workflows/release.yml) · [Outillage](../release/) · [Exigences](../docs/exigences.md)
