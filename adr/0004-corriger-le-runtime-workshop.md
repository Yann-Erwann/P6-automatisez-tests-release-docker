# ADR-0004 · Corriger le runtime de Workshop et qualifier PostgreSQL avec l’API

| Statut | Date | Exigences |
| --- | --- | --- |
| Retenue pour Workshop | 2026-12-10 | SRC-001, SEC-004, SEC-005, CI-002 |

## Motif et choix

Le scan de Workshop 0.2.4 a relevé deux alertes critiques dans Spring MVC 6.2.19. La bibliothèque standard Go de `gosu` dans l’image officielle PostgreSQL 17.12 comptait 25 occurrences élevées et une critique. Le seuil de publication porte sur les deux images nécessaires au fonctionnement de Workshop. [Scan initial](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48516788984) · [Seuil retenu](0003-qualifier-les-images-avant-publication.md)

Les correctifs Spring Framework 6.2.20 relèvent du support commercial. Le projet utilise la distribution publique de Spring Boot 4, qui gère une version corrigée de Spring MVC, avec Java 21 et le wrapper Gradle 8.14.8. Le générateur OpenAPI cible Spring Boot 4 et Jackson 3. Dans les deux tests unitaires de services, Mockito initialise les dépôts simulés. [Avis Spring MVC](https://spring.io/security/cve-2026-47884/) · [Second avis Spring MVC](https://spring.io/security/cve-2026-47890/) · [Build du projet](../back/build.gradle)

La base conserve le digest amont de PostgreSQL 17.12 Alpine, son point d’entrée, son UID et son format de données. Le Dockerfile remplace `/usr/local/bin/gosu` par un exécutable construit depuis la révision amont de gosu 1.20 avec une version corrigée de Go. La source et l’image du compilateur sont épinglées. Ce choix permet de livrer le correctif avant l’arrivée d’une nouvelle image officielle et engage le projet à suivre les avis Go et les mises à jour de la base. À chaque mise à jour amont, vérifier si l’image officielle peut reprendre directement ce rôle. [Dockerfile de la base](../docker/workshop/postgres.Dockerfile) · [Version amont de gosu](https://github.com/tianon/gosu/releases/tag/1.20)

## Conséquences et vérification

Compose utilise le même service `db`, les mêmes fichiers de secrets et le même volume nommé. Pour qualifier un changement de base, sauvegarder un atelier de recette avec sa notion, vérifier sa relecture après remplacement du conteneur sur le même volume, puis restaurer la sauvegarde sur un autre volume isolé. Vérifier les droits du rôle applicatif, la prochaine valeur de la séquence et la création puis la lecture d’un atelier par HTTP.

GitHub Actions construit et démarre les deux images ensemble. La CI analyse les archives OCI effectivement démarrées et joint leurs deux digests, inventaires CycloneDX et rapports Trivy au même artefact. Une occurrence élevée ou critique dans l’une des images bloque la publication des deux. Les transferts vers GHCR sont distincts. La vérification préalable des tags et la relance par digest permettent de reprendre une publication interrompue. [Qualification et transfert](../.github/workflows/image.yml) · [Recette HTTP](../.github/actions/smoke-image/action.yml)
