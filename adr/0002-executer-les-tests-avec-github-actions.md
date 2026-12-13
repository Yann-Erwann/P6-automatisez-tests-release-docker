# ADR-0002 · Exécuter les tests avec GitHub Actions

| Statut | Date | Exigence |
| --- | --- | --- |
| En service pour les tests applicatifs | 2026-12-09 | CI-001, TEST-001, TEST-002 |

## Contexte et décision

L’énoncé autorise GitHub Actions et GitLab CI. L’équipe a choisi GitHub Actions pour le dépôt hébergé sur GitHub et demandé que le YAML appelle directement npm et Gradle. Le lanceur Python de la première étape sert à la recette locale. Les changements de commande de test devront être répercutés dans les deux points d’entrée. [Workflow](../.github/workflows/ci.yml) · [Recette locale](../.github/scripts/tests/run-tests.py)

La matrice lance un job par application sur une machine Ubuntu distincte. Un échec Angular laisse le job Java aller à son terme et inversement. Ces jobs disposent du seul droit `contents: read` et leurs actions sont épinglées à un commit. Chacun réutilise son cache de dépendances selon sa clé et joint les XML à l’exécution, même lorsqu’une assertion échoue. [Workflow réutilisable des tests](../.github/workflows/reusable-tests.yml)

Les contrôles de l’outillage ont leur propre workflow réutilisable. Le pipeline principal l’appelle sur chaque push et chaque PR, en parallèle des suites applicatives. Les six jobs vérifient les workflows, le Bash, les règles de livraison, le lanceur Python et le moteur de release. Une régression de la CI bloque la construction des images. [Validation CI](../.github/workflows/ci-validation.yml)

Chaque PR dispose d’un groupe de concurrence. Une nouvelle révision annule l’exécution précédente de cette PR. Chaque push utilise son propre identifiant d’exécution pour qu’un nouveau push sur la branche de livraison puisse être qualifié sans interrompre celui en cours.

Le [bilan réutilisable](../.github/workflows/reusable-summary.yml) reçoit les compteurs JUnit et les conclusions des jobs. Il lit les artefacts et les statuts avec la permission `actions: read`, y compris quand une qualification échoue.

## Références internes au commit de la CI

Le 13 décembre 2026, pour CI-002 et PROD-001, les 37 appels internes adoptent la [syntaxe GitHub `$/`](https://github.blog/changelog/2026-07-30-reference-same-repository-actions-with-self-repository-syntax/). Un chemin relatif au répertoire de travail pouvait charger une action modifiée depuis le checkout. La résolution par GitHub rattache ces fichiers au commit exécuté.

[rhysd/actionlint 1.7.12](https://github.com/rhysd/actionlint/issues/711) refuse ces appels. La CI utilise [kjanat/actionlint 1.17.1](https://github.com/kjanat/actionlint/releases/tag/v1.17.1), qui les analyse directement. Ce choix change le mainteneur de l’outil. Vérifier les empreintes de l’archive et du modèle SARIF à chaque mise à jour. Tout diagnostic actionlint reste bloquant.

## Vérification

Le 10 décembre 2026, les cinq tests Angular et les deux tests Spring Boot ont réussi sur la PR nº 3 et sur le commit fusionné `e0c1c5f`. Le job **Bilan CI** reprend leurs compteurs JUnit par application. [Exécution de la PR](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48540544308) · [Bilan sur main](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48541470963/job/149137810149)

À cette date, les dix tests dédiés au lanceur Python ont réussi en local sur des projets temporaires. Ils contrôlent notamment le code de sortie et la fraîcheur des XML. Le 12 décembre 2026, le job [Validation CI / Lanceur Python](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48953931909/job/150567382916) a exécuté ces dix tests avec succès sur `main` au commit GitHub `24fe3099`.
