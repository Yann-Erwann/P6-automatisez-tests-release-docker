# ADR-0005 · Contrôler la publication des images

| Statut | Date | Exigences |
| --- | --- | --- |
| En service sur main, vérifiée jusqu’aux attestations GHCR | 2026-12-10 | CI-002, SEC-005, PROD-001, PROD-003, PROD-005, PROD-006 |

## Contexte et options

Le job de construction exécutait aussi Trivy et produisait le SBOM. Son résultat ne permettait pas de savoir dans le graphe quel contrôle avait échoué. Les analyses de sources peuvent en outre détecter des dépendances de compilation, des secrets ou des défauts de configuration absents de l’image finale. Maintenir chaque contrôle dans un workflow indépendant compliquerait la décision de publication et le rattachement des preuves au commit.

## Décision et conséquences

Le workflow principal lance les tests applicatifs, la validation de la CI et les analyses de sources, puis la qualification des candidates. CodeQL analyse le code, OSV-Scanner les dépendances, Gitleaks les secrets dans l’historique Git, Trivy les secrets et la configuration de l’infrastructure dans la révision, zizmor et actionlint les workflows. Le contrôle final exige leur réussite et celle de la qualification des images avant la publication et la signature. Un dépôt mono-application qualifie uniquement le projet configuré. Dans ce dépôt, une alerte bloquante sur Workshop suspend aussi le nouveau tag d’Olympic pour cette révision. [Orchestration](../.github/workflows/ci.yml) · [Contrôles des sources](../.github/workflows/reusable-security.yml)

Le job **Autoriser la publication**, exigé par la règle de `main`, regroupe ces résultats. Il exige aussi l’envoi des SARIF lorsque le contexte l’autorise. Sur les PR de forks et les exécutions de Dependabot, il exige que cet envoi soit ignoré et que les analyses réussissent. Les artefacts restent disponibles dans l’exécution. Avant de démarrer la livraison, le pipeline compare la référence Git complète à celle de la branche par défaut en respectant la casse. Le job GHCR vérifie cette même condition avant d’accepter la candidate. [Tests de la CI](../.github/workflows/ci-validation.yml) · [Envoi des rapports](../.github/workflows/reusable-security-reports.yml)

Les runners Trivy, ZAP et de publication téléchargent la même archive OCI à partir de son identifiant et contrôlent le digest. ZAP observe les requêtes HTTP prédéfinies sur les candidates isolées, y compris les créations dans la base éphémère, les erreurs et les cas limites. Les transferts ajoutent du stockage et des entrées-sorties, y compris sur pull request. La rétention d’un jour limite le coût des archives OCI. Les petits rapports persistent indépendamment pour l’évaluation.

La publication exige un push qualifié sur la branche par défaut. La recette après téléchargement, la signature et les attestations possèdent chacune une preuve rattachée au digest. Une erreur après un transfert peut laisser une image disponible dans le registre. Le consommateur vérifie les attestations avant promotion. La surveillance périodique signale les nouveaux avis sur les digests déjà livrés.

La règle GitHub de `main` exige une pull request à jour et la réussite du contrôle **Autoriser la publication** émis par GitHub Actions. Elle s’applique aussi aux administrateurs. Au 10 décembre 2026, le nombre d’approbations humaines obligatoires est de zéro, y compris pour une PR générée avec un LLM. [Règle de branche](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/rules/29189663)

## Vulnérabilités dont l’exploitation est connue

Le 13 décembre 2026, pour PROD-001 et PROD-005, le contrôle local ajoute le [catalogue KEV de la CISA](https://github.com/cisagov/kev-data) aux seuils de gravité. Un seuil seul peut laisser passer une CVE modérée déjà exploitée. Bloquer chaque note confondrait les recommandations de configuration et les vulnérabilités de paquets. Le choix retenu bloque toute CVE du catalogue dans les résultats OSV et les images Trivy, sans retirer les autres contrôles.

La comparaison s’effectue sur le runner. Seul le catalogue public est téléchargé. Le rapport conserve sa provenance, sa date et son empreinte. Une indisponibilité des deux sources empêche de qualifier un rapport contenant des CVE. Le responsable de la livraison doit examiner l’exposition des composants restants et les avis sans CVE.

Les [tests de politique](../.github/tests/unit/kev.bats) couvrent le refus sur PostgreSQL, les alias OSV, les seuils existants et un catalogue incomplet. Le rejeu local des rapports du [push sur main du 12 décembre](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/49040015822) donne 40 CVE distinctes et aucune correspondance avec l’édition du 11 décembre. Le nouveau contrôle reste à confirmer sur GitHub en PR, sur un push puis lors de la surveillance.

## Dépendances du lanceur de tests Angular

Le 13 décembre 2026, Karma 6.4.4 et son ancien outil de nettoyage imposaient `glob` 7, concerné par [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). Le dépôt utilise désormais `karma-maintained` 6.4.9 sous le nom npm `karma`. Ce fork emploie la nouvelle API de glob. Les remplacements de `glob` et de `minimatch` se limitent à ses dépendances. Les bibliothèques applicatives, les tests fournis et les données olympiques sont conservés.

Le changement de mainteneur et la dépendance de développement `ua-parser-js` sous licence AGPL nécessitent une revue lors des mises à jour. La vérification locale couvre les signatures npm, les cinq tests Chromium, le build et l’absence de ces outils dans le bundle de production. OSV et npm audit ne signalent aucune vulnérabilité sur ce verrou.

## Faux positif Gitleaks dans le manifeste Kubernetes

Le 10 décembre 2026, le responsable du dépôt a classé comme faux positif l’occurrence `kubernetes-secret-yaml` de `back/k8s/secret.yaml`, ligne 3. Dans le commit qui introduit ce manifeste, `data` contient une seule clé, `username`, dont la valeur décodée est le nom de compte `postgres`. Ce commit porte l’identifiant `00ebc3a` dans l’historique local et `85ca57ab` sur GitHub.

La décision couvre cette seule combinaison de commit, chemin, règle et ligne. Toute autre détection bloque la publication. Le scanner examine aussi l’historique du manifeste depuis le commit approuvé. Si une révision en modifie ou en supprime le contenu, une nouvelle revue est nécessaire, même si une révision ultérieure restaure le fichier. Ce contrôle couvre les ajouts que Gitleaks peut manquer lorsqu’un diff ne contient qu’une partie du YAML. [Contrôle de l’historique](../.github/scripts/security/scan-git-secrets.sh)

## Exception de démarrage de PostgreSQL

Le 10 décembre 2026, une dérogation temporaire à `DS-0002` permettait à PostgreSQL de rétablir les permissions d’un fichier `PG_VERSION` restauré sous `root:root` en mode `0600`. Elle devait expirer le 9 janvier 2027. Le 13 décembre, l’équipe retire cette dérogation. [La politique Trivy](../.github/scripts/security/trivy-policy.py) bloque toutes les erreurs de configuration élevées et critiques. Le [Dockerfile PostgreSQL](../docker/workshop/postgres.Dockerfile) utilise `USER postgres` et reconstruit `gosu` avec `golang.org/x/sys` 0.44.0, version corrigée de [GO-2026-5024](https://pkg.go.dev/vuln/GO-2026-5024).

L’administrateur doit vérifier les propriétaires d’une sauvegarde physique avant de la remettre en service. En recette locale isolée, un atelier et sa notion ont été relus après remplacement sur le volume existant, puis après restauration logique sur un volume neuf. Le compte du serveur en PID 1 porte l’UID 70. Son répertoire de données appartient à `70:70` en mode `0700`. Aucun changement automatique de propriétaire n’est appliqué aux volumes.

## Modèles Kubernetes

Les trois Deployments fixent les demandes et limites de CPU et de mémoire et utilisent l’identité `10001:10001`. Valider ces valeurs en charge avant emploi. Les images et les secrets restent à renseigner. Les recettes du P6 utilisent Docker Compose.

Pour Olympic, exécuter `kubectl kustomize .` depuis la racine pour rendre ensemble le Deployment et le Service dans `p6-olympic`. Le [rendu Kustomize](../kustomization.yaml) conserve le port public 80 et cible le port nommé `http` du Pod. Nginx écoute sur 8080 sans modification du noyau. Appliquer le Service d’origine seul laisserait une cible incorrecte sur le port 80.

Pour Workshop, placer les Services, le Secret et le volume persistant dans `p6-workshop`. Prévoir une image PostgreSQL compatible avec cette identité et un volume distinct dont le répertoire de données appartient à `10001:10001` en mode `0700` ou `0750`. Conserver le volume Compose sous son propriétaire `70:70`.

## Vérification

- **Refus puis qualification.** Le 10 décembre 2026, les constats bloquants sur les dépendances npm et l’infrastructure ont fait échouer **Autoriser la publication**. La migration vers Angular 22 a corrigé les 124 occurrences npm élevées ou critiques. Un avis modéré subsistait dans le lockfile. Le durcissement des trois Deployments Kubernetes a corrigé neuf constats élevés. Le contrôle a ensuite réussi sur la PR nº 3 avant sa fusion. [Contrôle en échec](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48536915264/job/149120704594) · [Exécution de la PR corrigée](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48540544308)
- **Livraison sur main.** Pour le commit `e0c1c5f`, les trois images publiées sur GHCR ont été relues par digest. Pour chacune, la signature Cosign et les attestations de provenance SLSA et de SBOM CycloneDX ont été vérifiées. Le SBOM attesté correspond au rapport de qualification. [Bilan de livraison](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48541470963/job/149137810149) · [Digests des trois images](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/pull/3)
- **Surveillance après publication.** Une première réanalyse déclenchée manuellement a contrôlé les trois mêmes digests et relevé zéro vulnérabilité élevée ou critique dans les images. Le workflow prévoit aussi une réanalyse hebdomadaire. [Première réanalyse](https://github.com/Yann-Erwann/P6-automatisez-tests-release-docker/actions/runs/48542543953) · [Workflow de surveillance](../.github/workflows/security-scheduled.yml)
