# Décisions d’architecture du projet P6

| Décision | Statut |
| --- | --- |
| [ADR-0001 · Sécuriser les deux environnements Compose de recette](0001-securiser-les-environnements-compose.md) | Vérifiée le 9 décembre 2026 sur les deux environnements Compose, avec contrôle du réseau, des secrets, des droits SQL et de la restauration de données de recette. |
| [ADR-0002 · Exécuter les tests avec GitHub Actions](0002-executer-les-tests-avec-github-actions.md) | Retenue pour le job de test de chaque application. |
| [ADR-0003 · Qualifier les images avant publication](0003-qualifier-les-images-avant-publication.md) | GHCR retenu pour les candidates qualifiées de la branche par défaut. |
| [ADR-0004 · Corriger le runtime de Workshop et qualifier PostgreSQL avec l’API](0004-corriger-le-runtime-workshop.md) | Spring Boot 4 et PostgreSQL 17 avec un binaire `gosu` recompilé. La qualification porte sur les deux digests. |
| [ADR-0005 · Contrôler la publication des images](0005-controler-la-publication-des-images.md) | Contrôles de sources et de candidates, décision de publication et preuves par digest. |
| [ADR-0006 · Versionner indépendamment les deux applications](0006-versionner-independamment-les-applications.md) | Deux releases sémantiques indépendantes sont configurées ; la première exécution sur GitHub reste à vérifier. |

## Cadre fixé par la mission

Chaque application doit démarrer avec son propre Compose. Nginx doit servir le build Angular, et l’API construite avec Gradle doit s’exécuter avec une JRE et PostgreSQL (`DOCKER-001` à `DOCKER-003`). Les deux applications doivent partager un script de test et une configuration CI capables de produire les rapports JUnit XML, de publier les images et d’automatiser les releases avec `semantic-release`.

## Plateforme CI et registre d’images

GitHub Actions est retenu pour `CI-001`. À l’étape `CI-002`, vérifier les droits du job de build sur GHCR et l’accès de l’évaluateur aux images publiées. Pour `LIV-001`, consigner l’exécution de test de chaque application, son rapport JUnit et l’image identifiée par la branche et le SHA. [Décision du job de test](0002-executer-les-tests-avec-github-actions.md)

## Version et déclenchement des releases

Au 10 décembre 2026, le dépôt GitHub compte zéro tag Git et zéro GitHub Release. Le workflow configure désormais deux historiques indépendants et une première version `1.0.0`, mais `REL-001` et `REL-002` restent à vérifier sur GitHub après fusion. Les manifestes fournis `0.1.3` et `0.2.4` restent intacts ; leurs copies versionnées sont jointes aux releases. [Décision](0006-versionner-independamment-les-applications.md) · [Tags Git](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/tags) · [Releases GitHub](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/releases)

## Consigner un choix

Reprendre le [modèle d’ADR](modele.md) au prochain numéro libre. Citer les identifiants d’exigence, les options examinées, le critère qui a emporté la décision et ses conséquences. Ajouter ici le lien et le statut de la fiche. Une fois le choix mis en œuvre, joindre la preuve à la fiche. Si un arbitrage évolue, relier la nouvelle décision à celle qu’elle remplace.
