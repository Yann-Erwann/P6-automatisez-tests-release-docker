# ADR-0005 · Contrôler la publication des images

| Statut | Date | Exigences |
| --- | --- | --- |
| Retenue | 2026-12-10 | CI-002, SEC-005, PROD-001, PROD-003, PROD-005, PROD-006 |

## Contexte et options

Le job de construction exécutait aussi Trivy et produisait le SBOM. Son résultat ne permettait pas de savoir dans le graphe quel contrôle avait échoué. Les analyses de sources peuvent en outre détecter des dépendances de compilation, des secrets ou des défauts de configuration absents de l’image finale. Maintenir chaque contrôle dans un workflow indépendant compliquerait la décision de publication et le rattachement des preuves au commit.

## Décision et conséquences

Un workflow principal orchestre les tests et les analyses de sources, puis la qualification des candidates dans des workflows réutilisables. Le contrôle final exige leur réussite avant d’accorder aux jobs de livraison les permissions de publier et de signer. Un dépôt mono-application qualifie uniquement le projet configuré. Dans ce dépôt, une alerte bloquante sur Workshop suspend aussi le nouveau tag d’Olympic pour cette révision.

Les runners Trivy, ZAP et de publication téléchargent la même archive OCI à partir de son identifiant et contrôlent le digest. La recette ZAP observe des requêtes HTTP de lecture prédéfinies sur les candidates isolées. Les transferts ajoutent du stockage et des entrées-sorties, y compris sur pull request. La rétention d’un jour limite le coût des archives OCI. Les petits rapports persistent indépendamment pour l’évaluation.

La publication exige un push qualifié sur la branche par défaut. La recette après téléchargement, la signature et les attestations possèdent chacune une preuve rattachée au digest. Une erreur après un transfert peut laisser une image disponible dans le registre. Le consommateur vérifie les attestations avant promotion. La surveillance périodique signale les nouveaux avis sur les digests déjà livrés.

La règle GitHub de `main` exige une pull request à jour et la réussite du contrôle **Autoriser la publication** émis par GitHub Actions. Elle s’applique aussi aux administrateurs. [Règle de branche](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/rules/29189663)

## Exception de démarrage de PostgreSQL

L’entrypoint officiel prépare les permissions du volume de données, puis démarre le serveur avec l’identité `postgres`. Lors de la recette, imposer cet utilisateur dès l’entrée a empêché la lecture d’un `PG_VERSION` restauré avec les droits `root:root 0600`. L’entrypoint a rétabli les droits et conservé les données témoins lors du redémarrage.

Le responsable du dépôt a accepté la seule occurrence HIGH de `DS-0002` pour `docker/workshop/postgres.Dockerfile`, du 10 décembre 2026 au 9 janvier 2027 à 00 h 00 UTC, échéance exclue. Trivy conserve le constat dans ses rapports JSON et SARIF. Le bilan de politique compte les occurrences détectées, acceptées et bloquantes. La recette sur la candidate puis sur l’image relue depuis GHCR vérifie que le serveur PostgreSQL est le processus PID 1 et que ses UID correspondent au compte `postgres` non privilégié. Un échec interrompt la qualification ou la vérification de livraison. Un nouveau constat, une gravité critique ou l’expiration de l’exception rétablit le blocage applicable. Avant l’échéance, le mainteneur du dépôt refait la recette de restauration et décide si le bootstrap peut démarrer sans privilèges.

Les trois modèles Kubernetes des starters suivent la politique IaC commune. Leur validation utilise les contextes de sécurité et les montages attendus pour chaque conteneur. Ils restent des modèles de déploiement à renseigner. La cible utilisée dans les recettes du P6 est Docker Compose.

## Vérification

Sur branche, ouvrir les jobs de sources et d’images et comparer les rapports avec le bilan. Contrôler qu’un échec ou une analyse incomplète empêche les jobs de publication, y compris pour l’autre application. Sur la branche par défaut, rapprocher les digests des rapports, des tags et des signatures. Vérifier la provenance et le SBOM à partir de la référence immuable. Examiner séparément le statut effectif de la règle de protection GitHub si la fusion doit également être interdite. [Orchestration](../.github/workflows/ci.yml) · [Publication](../.github/workflows/release.yml) · [Surveillance](../.github/workflows/security-scheduled.yml)
