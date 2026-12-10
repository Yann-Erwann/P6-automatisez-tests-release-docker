# ADR-0002 · Exécuter les tests avec GitHub Actions

| Statut | Date | Exigence |
| --- | --- | --- |
| Retenue | 2026-12-09 | CI-001 |

## Contexte et décision

L’énoncé autorise GitHub Actions et GitLab CI. L’équipe a choisi GitHub Actions pour le dépôt hébergé sur GitHub et demandé que le YAML appelle directement npm et Gradle. Le lanceur Python de la première étape sert à la recette locale. Les changements de commande de test devront être répercutés dans les deux points d’entrée. [Workflow](../.github/workflows/ci.yml) · [Recette locale](../.github/scripts/tests/run-tests.py)

La matrice lance un job par application sur une machine Ubuntu distincte. Un échec Angular laisse le job Java aller à son terme et inversement. Le jeton du workflow dispose du seul droit `contents: read` et les actions utilisées sont épinglées à un commit. Chaque job réutilise son cache de dépendances selon sa clé et joint les XML à l’exécution, même lorsqu’une assertion échoue. [Mode d’emploi](../README.md#vérifier-les-tests-dans-github-actions)

## Vérification

Sur une branche de développement, relever le SHA d’un push et celui de la fusion de test d’une pull request. Pour chaque événement, ouvrir les deux jobs et leurs artefacts JUnit. À clé identique, vérifier dans les journaux qu’une deuxième exécution a restauré le cache. [Événements GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)
