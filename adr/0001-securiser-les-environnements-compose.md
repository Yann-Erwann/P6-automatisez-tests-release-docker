# ADR-0001 · Sécuriser les deux environnements Compose de recette

| Statut | Date de consignation | Exigences concernées |
| --- | --- | --- |
| Mise en œuvre et vérifiée en recette locale | 2026-12-09 | DOCKER-001, DOCKER-002, DOCKER-003, SEC-001 à SEC-004 |

## Contexte et options

Le navigateur charge le site et son JSON depuis Nginx. Le client de l’API appelle Spring Boot, qui accède à PostgreSQL. Ces deux parcours peuvent fonctionner sur des réseaux Compose indépendants. Le starter publie le port 8080 de l’API sur les interfaces de l’hôte et garde le port de la base dans le réseau backend. [Service de données Angular](../front/src/app/core/services/olympic.service.ts) · [Compose backend](../back/docker-compose.yml)

Le starter fournit à Spring le rôle et le mot de passe utilisés pour initialiser PostgreSQL. Sur un volume neuf, l’image officielle attribue à ce rôle les droits de superutilisateur. Hibernate utilise aussi `ddl-auto=update` au démarrage. Garder ce fonctionnement simplifierait le premier lancement mais donnerait au processus HTTP le pouvoir de modifier la structure de la base. [Configuration Spring](../back/src/main/resources/application.properties) · [Initialisation de l’image PostgreSQL](https://github.com/docker-library/docs/blob/master/postgres/README.md#postgres_user)

## Décision et conséquences

| Sujet | Configuration retenue pour la recette |
| --- | --- |
| **SEC-001 · Réseau** | Publier Nginx sur `127.0.0.1:80` et l’API sur `127.0.0.1:8080`. L’API joint PostgreSQL à `db:5432` sur son réseau Compose. La base a zéro port publié. Cette exposition réserve l’accès au poste de recette et laisse les deux applications indépendantes. |
| **SEC-002 · Droits SQL** | Le compte d’initialisation prépare la base, les tables et la séquence. Le rôle d’exécution `workshops_user` reçoit `CONNECT` sur `workshopsdb`, `USAGE` sur le schéma `public`, `SELECT` et `INSERT` sur les trois tables métier et `USAGE` sur `workshop_model_id_seq`. Il ne possède ni la base ni les objets, et ne reçoit aucun droit d’administration ou de création de schéma ou de table persistante dans le schéma métier, y compris via `PUBLIC`. L’API utilise `SPRING_JPA_HIBERNATE_DDL_AUTO=validate` après préparation du schéma. Les trois tables sont `notion_model`, `workshop_model` et `workshop_model_notions`. [Schéma du starter](../back/db/00001_0.0.0_init_create.sql) |
| **SEC-003 · Secrets** | Utiliser deux mots de passe distincts, fournis à l’exécution par des fichiers privés hors du dépôt et du contexte de build. Compose monte les secrets uniquement dans les services qui en ont besoin. La base lit son secret d’initialisation via `POSTGRES_PASSWORD_FILE`. Lors du provisionnement, l’initialisation a aussi besoin du secret du rôle applicatif. Spring lit uniquement ce dernier, monté sous `/run/secrets/spring.datasource.password`, avec `SPRING_CONFIG_IMPORT=configtree:/run/secrets/`. Nginx ne reçoit aucun secret SQL. Les journaux, les images et les preuves de recette doivent rester exempts de valeurs secrètes. [Secrets Compose](https://docs.docker.com/compose/how-tos/use-secrets/) · [Configuration par fichiers de Spring Boot 3.2.4](https://docs.spring.io/spring-boot/docs/3.2.4/reference/html/features.html#features.external-config.files.configtree) |
| **SEC-004 · Version de PostgreSQL** | Garder 13.23 comme référence de la recette historique et retenir **PostgreSQL 17** pour la prochaine recette Docker. La branche 13 a atteint sa fin de support le 13 novembre 2025 et la branche 17 est maintenue jusqu’au 8 novembre 2029. Utiliser le correctif 17.x maintenu au moment du build et relever la version exacte et le digest de l’image testée. [Politique de support PostgreSQL](https://www.postgresql.org/support/versioning/) |

La boucle locale suppose un poste de recette de confiance. Les utilisateurs du poste peuvent joindre les ports publiés et ses administrateurs peuvent lire les fichiers de secrets. Une ouverture à d’autres utilisateurs ou machines demande de réexaminer l’authentification et le transport. Le lancement Java hors Compose conserve l’injection existante par `SPRING_DATASOURCE_PASSWORD`. Pour le conteneur Spring, la propriété provient du fichier monté.

Pour une base existante, préparer un volume de recette distinct. Sauvegarder la base source, restaurer sur la cible, contrôler les propriétaires et les droits, puis relire un atelier témoin par l’API. La branche 17 conserve le chemin de volume de l’image 13 et le changement de version majeure exige une migration des données. Changer les variables d’initialisation agit sur les volumes neufs. La rotation d’un secret existant doit aussi mettre à jour le rôle PostgreSQL. [Mises à niveau PostgreSQL](https://www.postgresql.org/support/versioning/) · [Données de l’image PostgreSQL](https://github.com/docker-library/docs/blob/master/postgres/README.md#pgdata)

## Vérification

**Contrôle effectué sur le starter au commit `9512b8b`.** La résolution de `back/docker-compose.yml` avec un secret factice confirme le port hôte 8080 sans adresse de liaison explicite, l’absence de port publié pour `db`, l’image `postgres:13` et le partage du rôle et du secret. Une seconde validation avec un environnement vide confirme que Compose refuse l’absence du secret. Ces deux contrôles portent sur le modèle de configuration.

**Contrôles prévus sur les images candidates aux étapes 3 et 5**

1. Relever les ports effectivement publiés, ouvrir le site sur `localhost:80` et appeler `GET /api/workshops` sur `localhost:8080`. Vérifier que le service `db` a zéro port hôte.
2. Identifier le rôle effectif de la connexion applicative. Contrôler ses attributs, ses appartenances, les propriétaires d’objets et ses privilèges effectifs via `pg_roles`, `has_database_privilege`, `has_schema_privilege`, `has_table_privilege` et `has_sequence_privilege`. Créer une notion puis un atelier lié à cette notion et relire le lien par HTTP.
3. Vérifier les noms et destinations des montages de secrets par service, sans afficher leur contenu. Sur une copie de recette, retirer le fichier requis et constater l’échec du démarrage. Contrôler les images et journaux avec des secrets factices. Si le provisionnement utilise `psql`, désactiver la réimpression des entrées contenant des identifiants. [Lanceur SQL fourni](../back/db/init_db.sh)
4. Relever `SHOW server_version` et le digest de l’image PostgreSQL. Sur le volume de recette, vérifier la restauration, la création et la relecture d’un atelier. La personne chargée de la recette rapproche ces résultats des droits SQL et de l’image effectivement utilisée.

**Résultats de l’étape 5, le 9 décembre 2026.** Chromium a affiché les cinq pays sur le port 80. Sur le port 8080, l’API a créé une notion et un atelier puis les a relus après recréation du conteneur PostgreSQL 17.12 sur le même volume. Les sessions JDBC utilisaient le rôle restreint. Les deux fichiers secrets étaient distincts et leur absence empêchait le démarrage du service concerné. Dans une base cible séparée, un dump de données issu de PostgreSQL 13.23 a restitué l’atelier témoin, sa notion et la séquence. [Compose Olympic](../docker/olympic/docker-compose.yml) · [Compose Workshop](../docker/workshop/docker-compose.yml)
