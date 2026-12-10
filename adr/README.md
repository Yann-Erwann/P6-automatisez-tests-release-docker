# Décisions d’architecture du projet P6

| Décision | Statut |
| --- | --- |
| [ADR-0001 · Sécuriser les deux environnements Compose de recette](0001-securiser-les-environnements-compose.md) | Vérifiée le 9 décembre 2026 sur les deux environnements Compose, avec contrôle du réseau, des secrets, des droits SQL et de la restauration de données de recette. |
| [ADR-0002 · Exécuter les tests avec GitHub Actions](0002-executer-les-tests-avec-github-actions.md) | Cinq tests Angular et deux tests Spring Boot réussis sur la PR nº 3 et sur `main`. |
| [ADR-0003 · Qualifier les images avant publication](0003-qualifier-les-images-avant-publication.md) | Les trois images du commit `e0c1c5f` ont été publiées sur GHCR et testées par digest après téléchargement. |
| [ADR-0004 · Corriger le runtime de Workshop et qualifier PostgreSQL avec l’API](0004-corriger-le-runtime-workshop.md) | L’API Spring Boot 4 et PostgreSQL 17.12 avec `gosu` recompilé ont passé ensemble la recette HTTP après publication. |
| [ADR-0005 · Contrôler la publication des images](0005-controler-la-publication-des-images.md) | Le contrôle obligatoire est actif sur `main`. Signatures, attestations de provenance et SBOM vérifiés pour les trois digests. |
| [ADR-0006 · Versionner indépendamment les deux applications](0006-versionner-independamment-les-applications.md) | Deux releases sémantiques indépendantes sont configurées ; la première exécution sur GitHub reste à vérifier. |

## Cadre fixé par la mission

Chaque application doit démarrer avec son propre Compose. Nginx doit servir le build Angular, et l’API construite avec Gradle doit s’exécuter avec une JRE et PostgreSQL (`DOCKER-001` à `DOCKER-003`). Les deux applications doivent partager un script de test et une configuration CI capables de produire les rapports JUnit XML, de publier les images et d’automatiser les releases avec `semantic-release`.

## Plateforme CI et registre d’images

Pour `CI-001` et `CI-002`, le **Bilan CI** de `main` présente les compteurs JUnit par application, les contrôles de sécurité et les liens vers les paquets GHCR. Le job de publication reçoit le droit d’écriture dans le registre après qualification. Pour `LIV-001`, l’accès aux rapports et aux images reste à vérifier avec les droits de l’évaluateur. [Bilan du commit e0c1c5f](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48541470963/job/149137810149)

## Version et déclenchement des releases

Au 10 décembre 2026, le dépôt GitHub compte zéro tag Git et zéro GitHub Release. Le workflow configure désormais deux historiques indépendants et une première version `1.0.0`, mais `REL-001` et `REL-002` restent à vérifier sur GitHub après fusion. Les manifestes fournis `0.1.3` et `0.2.4` restent intacts ; leurs copies versionnées sont jointes aux releases. [Décision](0006-versionner-independamment-les-applications.md) · [Tags Git](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/tags) · [Releases GitHub](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/releases)
